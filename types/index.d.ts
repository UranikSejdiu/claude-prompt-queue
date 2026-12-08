/** A held prompt; `images` are the saved paths of images it was sent with. */
export type QueueItem = { id: string; text: string; images?: string[] }

declare module 'claude-code' {
  interface PluginState {
    'prompt-queue': {
      items: Shaped<QueueItem[]>
      paused: boolean
      /** The id of the queued prompt being edited in the band, if any. */
      editing: string | null
      /** The id of the queued prompt whose ⋯ menu is open in the band, if any. */
      more: string | null
    }
  }
}
