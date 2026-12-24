// The controls, over whichever screen asked for them.
import { ASCII_BORDER } from '../capabilities'
import { useTerminalSize } from '../hooks/useTerminalSize'
import { COLORS } from '../sprites'
import { supportsBraille } from '../terminal'

const SECTIONS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'In a match',
    rows: [
      ['Left Right', 'Move. The newest key wins'],
      ['Space', 'Shoot. Hold to keep firing'],
      ['P', 'Pause, in a solo match'],
      ['X', 'End a solo match, or open the team menu'],
    ],
  },
  {
    title: 'In a room',
    rows: [
      ['Enter', 'Ready, or not ready'],
      ['S', 'Start alone, if nobody else is here'],
      ['L', 'Leave the room'],
    ],
  },
  {
    title: 'After a match',
    rows: [
      ['R', 'Play again, or vote for a rematch'],
      ['M', 'Main menu. Here it leaves the sounds alone'],
    ],
  },
  {
    title: 'Any time',
    rows: [
      ['M  N', 'Turn sounds or music off and on'],
      ['Q', 'Quit'],
    ],
  },
]

export function HelpScreen() {
  const { terminalWidth, terminalHeight } = useTerminalSize()
  return (
    <box
      position="absolute"
      width={terminalWidth}
      height={terminalHeight}
      justifyContent="center"
      alignItems="center"
      zIndex={20}
    >
      <box
        flexDirection="column"
        width={62}
        borderStyle="double"
        customBorderChars={supportsBraille() ? undefined : ASCII_BORDER}
        borderColor={COLORS.ui.borderHighlight}
        backgroundColor="#080d19"
        paddingLeft={3}
        paddingRight={3}
        paddingTop={1}
        paddingBottom={1}
      >
        <text fg={COLORS.ui.title}>
          <b>CONTROLS</b>
        </text>
        {SECTIONS.map(({ title, rows }) => (
          <box key={title} flexDirection="column" marginTop={1}>
            <text fg={COLORS.ui.label}>{title}</text>
            {rows.map(([key, does]) => (
              <box key={key} flexDirection="row" height={1}>
                <text fg={COLORS.ui.hotkey} width={13}>
                  {key}
                </text>
                <text fg={COLORS.ui.selectedText}>{does}</text>
              </box>
            ))}
          </box>
        ))}
        <text fg={COLORS.ui.label} marginTop={1}>
          ? or Esc to close
        </text>
      </box>
    </box>
  )
}
