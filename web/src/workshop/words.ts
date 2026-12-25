// What the game says, for reading in one go. The browser and the terminal
// often word the same thing on their own, so they sit side by side.
//
// {Braces} mark what changes from match to match. The test beside this file
// looks for the rest in the named source, so a rewrite there fails here.
import { HITS } from '../../../client-core/src/defeat'
import { clearTitle, waveBrief, waveTitle } from '../../../shared/chapter'
import { CHAPTER_WAVES } from '../../../shared/types'

export interface Line {
  /** Where or when it shows. */
  when: string
  browser?: string
  terminal?: string
}
export interface Lines {
  id: string
  title: string
  note?: string
  /** Where the words live, from the top of the project. */
  source: { browser: string; terminal?: string }
  list: Line[]
}

const both = (when: string, text: string): Line => ({ when, browser: text, terminal: text })
const chapter = Array.from({ length: CHAPTER_WAVES }, (_, i) => i + 1)

export const WORDS: Lines[] = [
  {
    id: 'words-waves',
    title: 'Wave titles',
    note: 'On the card before each wave. They repeat every eight waves.',
    source: { browser: 'shared/chapter.ts' },
    list: chapter.map((wave) => both(`Wave ${wave}`, waveTitle(wave))),
  },
  {
    id: 'words-briefs',
    title: 'Wave advice',
    note: 'The line under each title. A new player learns the rules from these.',
    source: { browser: 'shared/chapter.ts' },
    list: chapter.map((wave) => both(`Wave ${wave}, ${sentence(waveTitle(wave))}`, waveBrief(wave))),
  },
  {
    id: 'words-clear',
    title: 'Between waves',
    source: { browser: 'shared/chapter.ts' },
    list: [both('A wave is cleared', clearTitle(2)), both('A flagship is beaten', clearTitle(9).replace('1', '{1}'))],
  },
  {
    id: 'words-awards',
    title: 'Team awards',
    note: 'Under the wave cleared title.',
    source: { browser: 'shared/team.ts' },
    list: [
      both('Nobody lost a ship', 'PERFECT WAVE!'),
      both('The last ship flying took the final shot', 'LAST PLAYER SAVE!'),
    ],
  },
  {
    id: 'words-alerts',
    title: 'Alerts in a fight',
    note: 'On screen for two seconds, while players are dodging.',
    source: { browser: 'worker/src/game/chapter.ts' },
    list: [
      both('You shoot the commander', 'COMMANDER DOWN  /  FLEET DISRUPTED'),
      both('A beam takes a ship', 'P{2} CAPTURED  /  SHOOT THE CAPTOR'),
      both('A teammate shoots the captor', 'P{1} RESCUED P{2}'),
      both('The captor falls without a rescuer', 'P{2} FREED'),
      both('Nobody comes in time', 'P{2} LOST  /  RESCUE FAILED'),
      both('You shoot a diver heading for a teammate', 'P{1} SAVED P{3}  +{50}'),
    ],
  },
  {
    id: 'words-standing',
    title: 'Alerts that stay',
    note: 'On screen until things change.',
    source: { browser: 'shared/chapter.ts' },
    list: [
      both('A ship is held by a captor', 'FREE P{2} IN {9s}  /  SHOOT THE CAPTOR'),
      both('One ship is left in a team', 'LAST STAND  /  P{1}'),
    ],
  },
  {
    id: 'words-saved',
    title: 'Last stand won',
    source: { browser: 'worker/src/game/reducer.ts' },
    list: [both('The last ship clears the wave', 'P{1} SAVED THE SQUAD')],
  },
  {
    id: 'words-highlights',
    title: 'What a player is praised for',
    note: 'One line each on the results screen. The first that applies wins, in this order.',
    source: { browser: 'shared/chapter.ts' },
    list: [
      both('Won a last stand', 'LAST STAND  W{7}'),
      both('Freed teammates', 'RESCUER  x{2}'),
      both('Shot divers off teammates', 'GUARDIAN  x{3}'),
      both('Hit with half their shots or more', 'SHARPSHOOTER  {57}%'),
      both('Anyone else who hit something', 'ACE  x{27}'),
    ],
  },
  {
    id: 'words-menu',
    title: 'Main menu',
    source: { browser: 'web/src/components/LaunchScreen.tsx', terminal: 'client/src/components/LaunchScreen.tsx' },
    list: [
      both('First choice', 'SOLO GAME'),
      both('First choice, explained', 'Start immediately, 3 lives'),
      both('Second choice', 'CREATE ROOM'),
      both('Second choice, explained', 'Get room code to share with friends'),
      both('Third choice', 'JOIN ROOM'),
      both('Third choice, explained', 'Enter a room code'),
      both('Fourth choice', 'MATCHMAKING'),
      both('Fourth choice, explained', 'Auto-join an open game'),
    ],
  },
  {
    id: 'words-lobby',
    title: 'Lobby',
    source: { browser: 'web/src/components/LobbyScreen.tsx', terminal: 'client/src/components/LobbyScreen.tsx' },
    list: [
      { when: 'Say you are ready', browser: 'Ready', terminal: 'Ready Up' },
      { when: 'Change your mind', browser: 'Unready', terminal: 'Cancel Ready' },
      both('Play without waiting', 'Start Solo'),
      { when: 'Share the room', browser: 'Copy Link' },
      { when: 'The link is on the clipboard', browser: 'Copied!' },
      { when: 'The browser would not copy', browser: 'Share code' },
      { when: 'You are the only one here', browser: 'Waiting for another player…' },
      { when: 'Some are ready', browser: '{2}/{4} ready — starting when all ready', terminal: '(wait for others)' },
      { when: 'All are ready', browser: 'Starting in {1}…' },
      { when: 'A free place', browser: 'Open seat' },
    ],
  },
  {
    id: 'words-forfeit',
    title: 'Forfeit box',
    source: { browser: 'web/src/components/ForfeitDialog.tsx', terminal: 'client/src/components/TeamControls.tsx' },
    list: [
      both('Forfeit box heading', 'End game for everyone?'),
      { when: 'Forfeit box explanation', browser: 'Your team will lose this match. Choose Leave to let them play on.' },
      { when: 'Stay in the match', browser: 'Cancel', terminal: '[Enter/Esc] Cancel' },
      { when: 'Go alone', browser: 'Leave', terminal: '[L] Leave to main menu' },
      { when: 'End it', browser: 'End game for everyone', terminal: '[Y] Yes, end for everyone' },
    ],
  },
  {
    id: 'words-results',
    title: 'Results',
    source: { browser: 'web/src/components/GameOverScreen.tsx', terminal: 'client/src/components/GameOverScreen.tsx' },
    list: [
      both('Results heading', 'GAME OVER'),
      both('Results heading for a win, never seen in play', 'VICTORY'),
      { when: 'Score', browser: 'Score: {6420}', terminal: 'Final Score: {6420}' },
      { when: 'How far you got, Cel', browser: 'Wave {5}' },
      { when: 'How far you got, elsewhere', browser: 'Wave reached: {5}', terminal: 'Wave Reached: {5}' },
      { when: 'Your aliens, Cel', browser: 'Your kills {61}' },
      { when: 'Your aliens, elsewhere', browser: 'Aliens destroyed this run: {61}' },
      { when: 'Scoreboard heading', browser: 'MATCH SCOREBOARD', terminal: 'Player Stats:' },
      both('Play again alone', 'Play Again'),
      { when: 'Ask for a rematch', browser: 'Rematch', terminal: 'Vote for Rematch' },
      { when: 'Take it back', browser: 'Withdraw vote', terminal: 'Withdraw Vote' },
      { when: 'Rematch votes', browser: 'Rematch votes {2}/{4}', terminal: 'Rematch votes: {2}/{4}' },
      {
        when: 'How voting works',
        browser: 'Everyone who stays must vote, then ready up in this lobby.',
        terminal: 'Everyone who stays must vote to return to this lobby.',
      },
      { when: 'Leave a team', browser: 'Leave', terminal: 'Leave to Main Menu' },
      { when: 'Tell people', browser: 'Share Score' },
      { when: 'What gets shared', browser: 'I scored {6420} on wave {5} in Vaders! Play at {link}' },
    ],
  },
  {
    id: 'words-hits',
    title: 'Why the game ended',
    note: 'On the results screen. A tally of every ship lost follows.',
    source: { browser: 'client-core/src/defeat.ts' },
    list: [
      both('The aliens get down to you', 'The aliens reached the bottom.'),
      both('You leave', 'You ended the game.'),
      both('Your team leaves', 'Your team ended the game.'),
      both('You lose your last ship', '{Last ship} lost to {a diving alien}.'),
      ...Object.values(HITS).flatMap(({ lost, tip }) => (tip ? [both(`To ${lost}`, tip)] : [])),
    ],
  },
  {
    id: 'words-best',
    title: 'Best score',
    note: 'Under the score. Solo and team bests are kept apart, on this device only.',
    source: { browser: 'client-core/src/best.ts' },
    list: [
      both('Your first match', 'Saved as your score to beat'),
      both('A new best', 'New best score{, and your furthest wave}. Before: {6,420}'),
      both('Further than ever, but not a best score', 'Your furthest wave yet. Best score: {6,420}'),
      both('Any other match', 'Best: {6,420}, wave {5}'),
      both('On the main menu', 'Best solo {6,420}, wave {5}'),
    ],
  },
  {
    id: 'words-left',
    title: 'Somebody leaves',
    source: { browser: 'client-core/src/connection/useDepartures.ts' },
    list: [both('For three seconds', '{Comet} left the game')],
  },
  {
    id: 'words-touch',
    title: 'Phone and tablet',
    source: { browser: 'web/src/components/TouchGame.tsx' },
    list: [
      { when: 'The menu opens during a match', browser: 'Your team is still playing' },
      { when: 'The phone is turned upright', browser: 'Your game is paused.' },
      { when: 'Give up a team match', browser: 'Forfeit for all' },
      { when: 'Give up alone', browser: 'Forfeit' },
      { when: 'Close the menu', browser: 'Resume' },
    ],
  },
  {
    id: 'words-size',
    title: 'Not enough room',
    source: { browser: 'web/src/components/DeviceGate.tsx', terminal: 'client/src/App.tsx' },
    list: [
      { when: 'A phone held upright', browser: 'Rotate your device to play in landscape.' },
      { when: 'A very small phone', browser: 'Play needs at least 600 × 260 pixels. Try full screen.' },
      {
        when: 'A narrow window',
        browser: 'Widen your window to at least 600 pixels.',
        terminal: 'Please resize your terminal.',
      },
      { when: 'In the middle of a match', browser: 'A solo game waits for you. A team game carries on.' },
    ],
  },
  {
    id: 'words-network',
    title: 'Connection',
    source: { browser: 'web/src/App.tsx', terminal: 'client/src/App.tsx' },
    list: [
      { when: 'Joining', browser: 'Connecting...', terminal: 'Connecting to server...' },
      { when: 'The link dropped', browser: 'Connection lost. Reconnecting...', terminal: 'Reconnecting...' },
      { when: 'The link dropped, not trying', browser: 'Connection lost.' },
      { when: 'Go back to the menu', browser: 'Back to Menu' },
    ],
  },
  {
    id: 'words-gave-up',
    title: 'After five tries',
    source: { browser: 'client-core/src/connection/useGameConnection.ts' },
    list: [both('No reconnection', 'Connection lost. Could not reconnect after multiple attempts.')],
  },
  {
    id: 'words-refused',
    title: 'The server says no',
    source: { browser: 'client-core/src/connection/serverErrors.ts' },
    list: [
      both('A fifth player joins', 'That room is full. A room holds four players.'),
      both('The match has begun', 'That match has already started.'),
      both('The match is about to begin', 'That match is about to start, so it’s too late to join.'),
      both('An unknown code', 'There’s no room with that code.'),
      both('Joining twice', 'You’re already in this room.'),
      both('Your seat was given up', 'Your place in this room has gone.'),
      both('A stuck key or a script', 'Too many key presses at once. Slow down for a second.'),
      both('A message it can’t read', 'The server didn’t understand that. If it happens again, restart the game.'),
    ],
  },
  {
    id: 'words-busy',
    title: 'No room to be had',
    source: { browser: 'client-core/src/connection/roomResponse.ts' },
    list: [
      both('Too many rooms are open', 'Failed to {matchmake}: {503} — server busy, try again shortly'),
      both('Anything else', 'Failed to {create room}: {500}'),
    ],
  },
  {
    id: 'words-crash',
    title: 'A fault in the game',
    source: { browser: 'web/src/components/ErrorBoundary.tsx' },
    list: [
      { when: 'Crash heading', browser: 'Something went wrong' },
      { when: 'Crash message', browser: 'The {Game} screen crashed. This is a bug — please reload the page.' },
    ],
  },
  {
    id: 'words-pause',
    title: 'Paused',
    note: 'Only a solo match can stop.',
    source: { browser: 'web/src/components/PauseOverlay.tsx', terminal: 'client/src/components/PausePanel.tsx' },
    list: [
      both('P, help, or looking away', 'PAUSED'),
      { when: 'End the pause', browser: 'Resume', terminal: 'Resume' },
      { when: 'Leave the paused match', browser: 'Leave', terminal: 'End' },
    ],
  },
]

function sentence(text: string) {
  return text[0] + text.slice(1).toLowerCase()
}

/** The same meaning worded two ways. */
export const differs = ({ browser, terminal }: Line) => !!browser && !!terminal && browser !== terminal
