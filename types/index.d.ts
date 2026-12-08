export type QueueItem = { id: string; text: string }

declare module 'claude-code' {
  interface PluginState {
    'prompt-queue': {
      items: Shaped<QueueItem[]>
      paused: boolean
      /** The id of the queued prompt being edited in the band, if any. */
      editing: string | null
    }
  }
}
