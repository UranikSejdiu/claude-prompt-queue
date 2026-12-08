import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'prompt-queue',
  component: 'Pane',
  requestId: 'prompt-queue',
  surface: 'desktop',
  props: {
    title: 'Prompt queue',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const TURN = { answer: '', text: '', durationMs: 1, turnId: 't', reason: 'answer', isAborted: false } as const

// Stands in for the engine; returns the list of prompts the mod submitted.
function engine(on: any) {
  const sent: string[] = []
  on('command.register', () => ({ value: { command: 'queue' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.state', (_: unknown, e: any) => ({ status: e.status }))
  on('turn.start', (_: unknown, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.submit', (_: unknown, e: any) => {
    sent.push(e.text)
    return { text: e.text }
  })
  return sent
}

async function type(ui: any, text: string) {
  const field = await ui.find({ type: 'Input' })
  await ui.input({ key: field.key, text })
}

test('prompts queued during a turn go one per turn, in order', async ($, on) => {
  const sent = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: '', turnId: 't' })

  const ui = await $.ui.mount(PANE)
  await type(ui, 'first')
  await type(ui, 'second')
  await type(ui, 'third')
  expect(sent).toEqual([])
  expect((await ui.find({ type: 'Text', text: /3 waiting/ }))?.text).toContain('3 waiting')

  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['first'])
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['first', 'second'])
  await $.turn.complete({ ...TURN })
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['first', 'second', 'third'])
  await ui.unmount()
})

test('a subagent finishing does not advance the queue', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  await $.command.run({ command: 'queue', args: 'only one' } as any)
  await $.turn.complete({ ...TURN, agentId: 'sub' } as any)
  expect(sent).toEqual([])
})

test('a prompt added while idle is sent at once', async ($, on) => {
  const sent = engine(on)
  // no turn running
  const ui = await $.ui.mount(PANE)
  await type(ui, 'now please')
  expect(sent).toEqual(['now please'])
  await ui.unmount()
})

test('a stopped turn pauses the queue until resumed', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  const ui = await $.ui.mount(PANE)
  await type(ui, 'a')
  await type(ui, 'b')

  await $.turn.complete({ ...TURN, reason: 'aborted', isAborted: true } as any)
  expect(sent).toEqual([])
  expect((await ui.find({ type: 'Text', text: /Paused/ }))?.text).toContain('Paused')

  await ui.press({ key: 'pause' })
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['a'])
  await ui.unmount()
})

const BAND = {
  plugin: 'prompt-queue',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: true,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  },
} as const

const typed = (text: string, wait = false, kind = 'sdk') => ({ text, wait, origin: { kind } }) as any

test('the prefix holds a prompt mid-turn and the band lists it', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  const r: any = await $.prompt.submit(typed('>> write the tests'))
  expect(r.drop).toBeTruthy()
  expect(sent).toEqual([])

  const band = await $.ui.mount(BAND)
  expect((await band.find({ type: 'Text', text: /write the tests/ }))?.text).toContain('write the tests')
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['write the tests'])
  await band.unmount()
})

test('any prompt sent mid-turn is held by default, and goes after the turn', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  const r: any = await $.prompt.submit(typed('fix the header too'))
  expect(r.drop).toBeTruthy()
  expect(sent).toEqual([])
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['fix the header too'])
})

test('a plain prompt while idle starts its turn as usual', async ($, on) => {
  const sent = engine(on)
  // no turn running
  const r: any = await $.prompt.submit(typed('hello'))
  expect(r.drop).toBeUndefined()
  expect(sent).toEqual(['hello'])
})

test('a background agent alone does not hold a plain prompt', async ($, on) => {
  const sent = engine(on)
  await $.session.state({ status: 'busy' })
  await $.turn.start({ text: 'look around', turnId: 'bg', agentId: 'bg' } as any)
  const r: any = await $.prompt.submit(typed('start from 1'))
  expect(r.drop).toBeUndefined()
  expect(sent).toEqual(['start from 1'])
})

test('after a turn ends, the next plain prompt goes straight through', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  await $.turn.complete({ ...TURN })
  await $.prompt.submit(typed('next idea'))
  expect(sent).toEqual(['next idea'])
})

test('the queue-submit shortcut holds a prompt; a plain Enter passes', { options: { holdWhileWorking: false } }, async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  const held: any = await $.prompt.submit(typed('later please', true, 'composer'))
  expect(held.drop).toBeTruthy()
  const plain: any = await $.prompt.submit(typed('right now', false, 'composer'))
  expect(plain.drop).toBeUndefined()
  expect(sent).toEqual(['right now'])
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['right now', 'later please'])
})

test('a prefixed prompt while idle with nothing waiting goes straight through', async ($, on) => {
  const sent = engine(on)
  // no turn running
  await $.prompt.submit(typed('>> go'))
  expect(sent).toEqual(['go'])
})

test('capture off leaves prefixed prompts alone', { options: { capture: 'off' } }, async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  await $.prompt.submit(typed('>> literal', true))
  expect(sent).toEqual(['>> literal'])
})

test('a queued prompt can be edited from the band', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  await $.prompt.submit(typed('>> frist draft'))
  const band = await $.ui.mount(BAND)
  const dots: any = await band.find({ type: 'Button', text: '⋯' })
  await band.press({ key: dots.key })
  const edit: any = await band.find({ type: 'Button', text: 'edit' })
  await band.press({ key: edit.key })
  const field: any = await band.find({ type: 'Input' })
  await band.input({ key: field.key, text: 'first draft' })
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['first draft'])
  await band.unmount()
})

const withImage = (text: string) =>
  ({ text, wait: false, origin: { kind: 'sdk' }, attachments: [{ type: 'image', mediaType: 'image/png', id: 'img1' }] }) as any

test('a prompt with an image while idle goes straight through, image and all', async ($, on) => {
  const sent = engine(on)
  const r: any = await $.prompt.submit(withImage('look at this'))
  expect(r.drop).toBeUndefined()
  expect(sent).toEqual(['look at this'])
})

test('an image prompt mid-turn is never lost: if its image cannot be kept it goes now', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  const r: any = await $.prompt.submit(withImage('use this mockup'))
  if (r.drop) {
    // Kept: it waits like any other prompt and goes after the turn.
    expect(sent).toEqual([])
    await $.turn.complete({ ...TURN })
    expect(sent[0]).toContain('use this mockup')
  } else {
    expect(sent).toEqual(['use this mockup'])
  }
})

test('Steer sends a queued prompt into the running reply and skips the line', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  await $.prompt.submit(typed('>> first'))
  await $.prompt.submit(typed('>> urgent'))
  const band = await $.ui.mount(BAND)
  const steers: any[] = await band.findAll({ type: 'Button', text: /Steer/ })
  expect(steers.length).toBe(2)
  await band.press({ key: steers[1].key })
  expect(sent).toEqual(['urgent'])
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['urgent', 'first'])
  await band.unmount()
})

test('the ⋯ menu moves a prompt up the line', async ($, on) => {
  const sent = engine(on)
  await $.turn.start({ text: '', turnId: 't' })
  await $.prompt.submit(typed('>> a'))
  await $.prompt.submit(typed('>> b'))
  const band = await $.ui.mount(BAND)
  const dots: any[] = await band.findAll({ type: 'Button', text: '⋯' })
  await band.press({ key: dots[1].key })
  const up: any = await band.find({ type: 'Button', text: 'move up' })
  await band.press({ key: up.key })
  await $.turn.complete({ ...TURN })
  expect(sent).toEqual(['b'])
  await band.unmount()
})
