import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAndroidBackHandler } from '../src/android-back.ts';

function backFrom(initialRoute) {
  let route = initialRoute;
  const actions = [];
  const handler = createAndroidBackHandler({
    isOverview: () => route === 'overview',
    showOverview: () => { route = 'overview'; actions.push('overview'); },
    promptExit: () => actions.push('prompt'),
    exitApp: () => actions.push('exit'),
  });
  return { ...handler, actions };
}

test('Android Back goes to Overview first and exits on the next quick swipe', () => {
  const back = backFrom('entry');
  assert.equal(back.onBack(0), true);
  assert.deepEqual(back.actions, ['overview', 'prompt']);
  assert.equal(back.onBack(500), true);
  assert.deepEqual(back.actions, ['overview', 'prompt', 'exit']);
});

test('Android Back on Overview needs a fresh pair after expiry or backgrounding', () => {
  const back = backFrom('overview');
  back.onBack(0);
  back.onBack(2001);
  back.reset();
  back.onBack(2200);
  assert.deepEqual(back.actions, ['prompt', 'prompt', 'prompt']);
  back.onBack(4000);
  assert.deepEqual(back.actions, ['prompt', 'prompt', 'prompt', 'exit']);
});
