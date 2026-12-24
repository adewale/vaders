// A solo match has stopped on the server. The board stays in view around this.
import { ASCII_BORDER } from '../capabilities'
import { useTerminalSize } from '../hooks/useTerminalSize'
import { COLORS } from '../sprites'
import { supportsBraille } from '../terminal'

export function PausePanel() {
  const { terminalWidth, terminalHeight } = useTerminalSize()
  return (
    <box
      position="absolute"
      width={terminalWidth}
      height={terminalHeight}
      justifyContent="center"
      alignItems="center"
      zIndex={10}
    >
      <box
        flexDirection="column"
        alignItems="center"
        borderStyle="double"
        customBorderChars={supportsBraille() ? undefined : ASCII_BORDER}
        borderColor={COLORS.ui.borderHighlight}
        backgroundColor="#080d19"
        paddingLeft={3}
        paddingRight={3}
      >
        <text fg={COLORS.ui.title}>
          <b>PAUSED</b>
        </text>
        <text fg={COLORS.ui.selectedText}>
          <span fg={COLORS.ui.hotkey}>[P]</span> Resume{'   '}
          <span fg={COLORS.ui.hotkey}>[?]</span> Controls{'   '}
          <span fg={COLORS.ui.hotkey}>[X]</span> End
        </text>
      </box>
    </box>
  )
}
