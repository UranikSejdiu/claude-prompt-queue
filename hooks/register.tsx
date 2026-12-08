import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptOrigin, Register } from 'claude-code'

import type { QueueItem } from '../types'

const PANE = 'prompt-queue'
const TITLE = 'Prompt queue'
const BAND_ROWS = 5 // queued prompts listed in the band before "+N more"

const items = atom({ plugin: 'prompt-queue', key: 'items' } as const, [], {
  shape: 'items-1',
})
const paused = atom({ plugin: 'prompt-queue', key: 'paused' } as const, false)
const editing = atom({ plugin: 'prompt-queue', key: 'editing' } as const, null)

// Submissions a person made themselves: their own prompt box, the phone or web
// bridge, the desktop app (an SDK host), or a channel the engine can't stamp.
const PERSON: ReadonlySet<PromptOrigin['kind']> = new Set(['composer', 'bridge', 'sdk', 'unclassified'])

// Module state: starts over on reload, which is harmless.
// Whether a main-conversation reply turn is running. Not session.state's status,
// which stays 'busy' while a background agent runs with no reply in progress.
let working = false
let draft = 0 // bumps the pane Input's key so a fresh, empty field is drawn

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

async function showCount($: EngineInterface, list: QueueItem[]) {
  await $.ui.status(list.length ? `queue: ${list.length}` : undefined)
}

// Pops the head and sends it as the person's own words. `consent` is passed
// only when a press or a typed command started this, so that turn is theirs.
async function sendNext($: EngineInterface, consent?: string) {
  let head: QueueItem | undefined
  const rest = await update($, items, list => {
    head = list[0]
    return list.slice(1)
  })
  await showCount($, rest)
  if (!head) return
  working = true // the submit starts a turn; don't send a second one first
  const left = rest.length ? ` (${rest.length} left)` : ''
  await $.ui.toast(`Queue: sending "${clip(head.text, 40)}"${left}`)
  void $.prompt.submit(
    consent ? { text: head.text, asUser: true, consent } : { text: head.text, asUser: true },
  )
}

async function push($: EngineInterface, text: string) {
  const list = await update($, items, l => [...l, { id: newId(), text }])
  await showCount($, list)
  return list
}

async function add($: EngineInterface, text: string, consent: string) {
  const clean = text.trim()
  if (!clean) return
  const list = await push($, clean)
  // Nothing running and nothing ahead of it: send right away.
  if (list.length === 1 && !working && !(await read($, paused))) {
    await sendNext($, consent)
  }
}

const removeItem = async ($: EngineInterface, id: string) =>
  showCount($, await update($, items, l => l.filter(x => x.id !== id)))

const moveItem = ($: EngineInterface, id: string, by: number) =>
  update($, items, l => {
    const i = l.findIndex(x => x.id === id)
    const j = i + by
    if (i < 0 || j < 0 || j >= l.length) return l
    const copy = [...l]
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
    return copy
  })

function clip(text: string, max: number) {
  const line = text.split('\n')[0] ?? ''
  const more = line.length < text.length
  if (line.length <= max) return more ? `${line} …` : line
  return `${line.slice(0, Math.max(1, max - 1))}…`
}

export const register: Register = (on, options) => {
  const capture = String(options.capture ?? 'both')
  const byKey = capture === 'both' || capture === 'key'
  const prefix = String(options.prefix ?? '>>').trim()
  const byPrefix = (capture === 'both' || capture === 'prefix') && prefix.length > 0
  const showBand = options.showBand !== false
  // Hold every prompt typed while Claude works, so Claude Code's own queue
  // doesn't push it into the running turn. capture 'off' turns this off too.
  const byWorking = capture !== 'off' && options.holdWhileWorking !== false

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'queue',
      description: 'Prompt queue: /queue <prompt> adds one, /queue opens the pane, /queue clear empties it',
    })
    // Without the band the pane is the only place the queue shows.
    if (!showBand) void $.ui.open({ id: PANE, title: TITLE })
    await showCount($, await read($, items))
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) working = true
    return next(e)
  })

  // Hold a prompt instead of sending it: the queue-submit shortcut, the prefix,
  // or any prompt typed while a turn is running.
  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || e.attachments?.length || !PERSON.has(e.origin.kind)) return next(e)
    const lead = e.text.trimStart()
    const viaPrefix = byPrefix && lead.startsWith(prefix)
    const viaKey = byKey && e.wait
    const viaWorking = byWorking && working
    if (!viaPrefix && !viaKey && !viaWorking) return next(e)

    const text = (viaPrefix ? lead.slice(prefix.length) : e.text).trim()
    if (!text) return { drop: 'Nothing to queue' }

    // Idle with nothing waiting: there is nothing to wait for, so send it now.
    const waiting = await read($, items)
    if (!working && !waiting.length && !(await read($, paused))) return next({ ...e, text })

    const list = await push($, text)
    await $.ui.toast(`Queued #${list.length}: "${clip(text, 40)}"`)
    return { drop: 'Held in the prompt queue' }
  })

  on('command.run', { command: 'queue' }, async ($, e) => {
    const args = e.args.trim()
    if (!args) {
      await $.ui.open({ id: PANE, title: TITLE })
      return { text: 'Prompt queue opened.' }
    }
    if (args === 'clear') {
      await update($, items, () => [])
      await showCount($, [])
      return { text: 'Prompt queue cleared.' }
    }
    await add($, args, 'Typed /queue')
    const n = (await read($, items)).length
    return { text: n ? `Queued (${n} waiting).` : 'Sent.' }
  })

  // The FIFO step: when a main-conversation turn ends normally, send the next.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId) return done
    working = false
    const list = await read($, items)
    if (!list.length || (await read($, paused))) return done
    if (e.reason !== 'answer' || e.isAborted) {
      await update($, paused, () => true)
      await $.ui.toast('Queue paused: the turn was stopped or failed.')
      return done
    }
    await sendNext($)
    return done
  })

  // Waiting prompts above the input, one dim "↳" line each, as Codex lists them.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!showBand || e.props.hasSurvey || e.props.view.agentId) return next(e)
    const list = await read($, items)
    if (!list.length) return next(e)
    const isPaused = await read($, paused)
    const edit = await read($, editing)
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const cols = Math.max(16, e.props.bodyColumns - 18)
    const shown = list.slice(0, BAND_ROWS)

    return (
      <Box flexDirection="column">
        {shown.map(item =>
          item.id === edit ? (
            <Input
              key={`edit-${item.id}`}
              value={item.text}
              rows={2}
              autoFocus
              submitLabel="save"
              onSubmit={async value => {
                const clean = value.trim()
                if (clean) await update($, items, l => l.map(x => (x.id === item.id ? { ...x, text: clean } : x)))
                else await removeItem($, item.id)
                await update($, editing, () => null)
              }}
            />
          ) : (
            <Box key={item.id} flexDirection="row" gap={1} alignItems="center">
              <Text dimColor>↳</Text>
              <Box flexGrow={1} flexShrink={1}>
                <Text dimColor italic wrap="truncate-end">
                  {clip(item.text, cols)}
                </Text>
              </Box>
              <Button key={`edit-${item.id}`} plain dimColor onPress={() => update($, editing, () => item.id)}>
                edit
              </Button>
              <Button key={`rm-${item.id}`} plain dimColor onPress={() => removeItem($, item.id)}>
                ✕
              </Button>
            </Box>
          ),
        )}
        <Box flexDirection="row" gap={1}>
          <Text dimColor>
            {list.length > BAND_ROWS ? `+${list.length - BAND_ROWS} more · ` : ''}
            {isPaused ? 'queue paused' : e.props.isWorking ? 'sends when this turn ends' : 'next sends after the next turn'}
          </Text>
          {isPaused && (
            <Button key="resume" plain dimColor onPress={() => update($, paused, () => false)}>
              resume
            </Button>
          )}
          {!isPaused && !e.props.isWorking && !working && (
            <Button key="send" plain dimColor onPress={() => sendNext($, 'Pressed send now in the queue band')}>
              send now
            </Button>
          )}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const list = await read($, items)
    const isPaused = await read($, paused)
    const cols = Math.max(20, (e.props?.bodyColumns ?? 40) - 10)
    const how = [byWorking && 'any prompt sent while Claude works', byKey && 'the queue shortcut',byPrefix && `"${prefix}" before a prompt`, '/queue'].filter(Boolean).join(', ')

    return (
      <Box flexDirection="column" gap={1}>
        <Input
          key={`add-${draft}`}
          placeholder="Type a prompt to queue…"
          submitLabel="queue"
          rows={2}
          onSubmit={async value => {
            draft++
            await add($, value, 'Added a prompt in the queue pane')
          }}
        />
        <Text dimColor>
          {isPaused
            ? 'Paused. Nothing is sent until you resume.'
            : list.length
              ? `${list.length} waiting · next one goes when the current turn ends`
              : `Empty. Queue with ${how}; prompts go one per turn, in order.`}
        </Text>
        <Box flexDirection="row" gap={1} flexWrap="wrap">
          <Button key="pause" onPress={() => update($, paused, p => !p)}>
            {isPaused ? 'Resume' : 'Pause'}
          </Button>
          {list.length > 0 && !working && (
            <Button key="send" variant="primary" onPress={() => sendNext($, 'Pressed Send next in the queue pane')}>
              Send next
            </Button>
          )}
          {list.length > 0 && (
            <Button key="clear" onPress={async () => showCount($, await update($, items, () => []))}>
              Clear
            </Button>
          )}
        </Box>
        <Box flexDirection="column">
          {list.map((item, i) => (
            <Box key={item.id} flexDirection="row" gap={1} alignItems="center">
              <Text dimColor tabular>
                {`${i + 1}.`}
              </Text>
              <Box flexGrow={1} flexShrink={1}>
                <Text wrap="truncate-end">{clip(item.text, cols)}</Text>
              </Box>
              {i > 0 && (
                <Button key={`up-${item.id}`} plain onPress={() => moveItem($, item.id, -1)}>
                  ↑
                </Button>
              )}
              <Button key={`rm-${item.id}`} plain onPress={() => removeItem($, item.id)}>
                ✕
              </Button>
            </Box>
          ))}
        </Box>
      </Box>
    )
  })
}
