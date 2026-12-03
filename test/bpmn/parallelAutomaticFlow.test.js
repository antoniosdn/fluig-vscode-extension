'use strict';

// Fila de vencimento: entre os mesmos dois elementos o Fluig aceita um fluxo manual (antecipar)
// e um fluxo automático por prazo. Qualquer outra repetição continua recusada.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../../src/bpmn/cli/main');
const { parseProcess } = require('../../src/bpmn/processModel');
const { validateProcess } = require('../../src/bpmn/processValidator');

async function cli(...argv) {
  return (await run(argv)).output;
}

async function apply(file, operations) {
  return cli('apply', file, '--ops', JSON.stringify(operations));
}

async function fila(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fluig-bpmn-fila-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const created = await cli('new', 'fila', '--project', root);
  assert.equal(created.ok, true, created.error);
  const montado = await apply(created.file, [
    { type: 'deleteElements', elementIds: ['endevent6'] },
    { type: 'createConnectedTask', task: { sourceId: 'task4' }, properties: { name: 'Anexar comprovante' }, as: 'anexar' },
    { type: 'createConnectedEndEvent', endEvent: { sourceId: '$anexar' } }
  ]);
  assert.equal(montado.ok, true, montado.error);
  return { file: created.file, anexar: montado.names.anexar.elementId };
}

function fluxosEntre(file, sourceId, targetId) {
  const model = parseProcess(fs.readFileSync(file, 'utf8'));
  return model.flows.filter((flow) => flow.attributes.sourceRef === sourceId && flow.attributes.targetRef === targetId);
}

test('aceita um fluxo automático ao lado do manual entre os mesmos elementos', async (t) => {
  const { file, anexar } = await fila(t);
  const result = await apply(file, [
    { type: 'createConnection', connection: { sourceId: 'task4', targetId: anexar, automatic: true }, properties: { name: 'Prazo vencido' } }
  ]);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.validation, { ok: true, errors: [], warnings: [] });

  const fluxos = fluxosEntre(file, 'task4', anexar);
  assert.equal(fluxos.length, 2);
  const automaticos = fluxos.filter((flow) => flow.attributes.fluxoAutomatico === 'true');
  assert.equal(automaticos.length, 1);
  assert.equal(automaticos[0].name, 'Prazo vencido');
  assert.equal(validateProcess(parseProcess(fs.readFileSync(file, 'utf8'))).ok, true);
});

test('fluxoAutomatico em properties também libera o segundo fluxo', async (t) => {
  const { file, anexar } = await fila(t);
  const result = await apply(file, [
    { type: 'createConnection', connection: { sourceId: 'task4', targetId: anexar }, properties: { fluxoAutomatico: 'true' } }
  ]);
  assert.equal(result.ok, true, result.error);
  assert.equal(fluxosEntre(file, 'task4', anexar).filter((flow) => flow.attributes.fluxoAutomatico === 'true').length, 1);
});

test('recusa um segundo fluxo manual entre os mesmos elementos', async (t) => {
  const { file, anexar } = await fila(t);
  const antes = fs.readFileSync(file, 'utf8');
  const result = await apply(file, [
    { type: 'createConnection', connection: { sourceId: 'task4', targetId: anexar } }
  ]);
  assert.equal(result.ok, false);
  assert.match(result.error, /Já existe um fluxo direto entre estes elementos/);
  assert.equal(fs.readFileSync(file, 'utf8'), antes);
});

test('recusa um segundo fluxo automático entre os mesmos elementos', async (t) => {
  const { file, anexar } = await fila(t);
  const result = await apply(file, [
    { type: 'createConnection', connection: { sourceId: 'task4', targetId: anexar, automatic: true } },
    { type: 'createConnection', connection: { sourceId: 'task4', targetId: anexar, automatic: true } }
  ]);
  assert.equal(result.ok, false);
  assert.match(result.error, /Já existe um fluxo automático entre estes elementos/);
});

test('reconectar não cria par repetido do mesmo tipo', async (t) => {
  const { file, anexar } = await fila(t);
  const criado = await apply(file, [
    { type: 'createConnectedTask', task: { sourceId: 'task4' }, properties: { name: 'Outra' }, as: 'outra' }
  ]);
  assert.equal(criado.ok, true, criado.error);
  const result = await apply(file, [
    { type: 'reconnectSequenceFlow', reconnection: { flowId: criado.names.outra.flowId, endpoint: 'target', newElementId: anexar } }
  ]);
  assert.equal(result.ok, false);
  assert.match(result.error, /Já existe um fluxo direto entre estes elementos/);
});
