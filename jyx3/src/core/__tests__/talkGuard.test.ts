import { describe, expect, it } from 'vitest';
import { DEFAULT_TALK_GUARD_CONFIG, TalkAdvanceGuard } from '../navigation/talkGuard';

describe('TalkAdvanceGuard', () => {
  const { pressGuardMs, holdDelayMs, holdIntervalMs } = DEFAULT_TALK_GUARD_CONFIG;

  it('protects newly opened talk lines and rapid taps in talk scope', () => {
    const guard = new TalkAdvanceGuard();

    // Dialogue opens at t = 1000
    guard.syncScope('talk', 1000);

    // Pressing Space too soon after dialogue appears is blocked
    expect(guard.shouldAllowAccept('talk', false, 1000 + pressGuardMs - 10)).toBe(false);
    guard.onAcceptKeyUp();

    // Once protection window passes, press succeeds
    const firstAdvanceAt = 1000 + pressGuardMs;
    expect(guard.shouldAllowAccept('talk', false, firstAdvanceAt)).toBe(true);
    guard.onAcceptKeyUp();

    // Accidental double-tap within pressGuardMs is blocked
    expect(guard.shouldAllowAccept('talk', false, firstAdvanceAt + 80)).toBe(false);
    guard.onAcceptKeyUp();

    // Subsequent tap after pressGuardMs succeeds
    expect(guard.shouldAllowAccept('talk', false, firstAdvanceAt + pressGuardMs)).toBe(true);
  });

  it('advances continuously when holding Space in talk with hold delay and controlled interval', () => {
    const guard = new TalkAdvanceGuard();
    guard.syncScope('talk', 0);

    // Initial press at t = 1000 advances line 1 -> line 2
    expect(guard.shouldAllowAccept('talk', false, 1000)).toBe(true);

    // Brief null/world gap while next talk line mounts (continuous dialogue)
    guard.syncScope('world', 1005);
    guard.syncScope('talk', 1020);

    // Repeat before holdDelayMs is blocked
    expect(guard.shouldAllowAccept('talk', true, 1000 + holdDelayMs - 20)).toBe(false);

    // Repeat at holdDelayMs advances line 2 -> line 3
    const repeat1At = 1000 + holdDelayMs;
    expect(guard.shouldAllowAccept('talk', true, repeat1At)).toBe(true);

    // Repeats inside holdIntervalMs are blocked
    expect(guard.shouldAllowAccept('talk', true, repeat1At + 100)).toBe(false);
    expect(guard.shouldAllowAccept('talk', true, repeat1At + holdIntervalMs - 10)).toBe(false);

    // Repeat at holdIntervalMs advances line 3 -> line 4
    expect(guard.shouldAllowAccept('talk', true, repeat1At + holdIntervalMs)).toBe(true);
  });

  it('does NOT apply protection time to choice boxes, while still blocking held Space on choice boxes', () => {
    const guard = new TalkAdvanceGuard();
    guard.syncScope('talk', 0);

    // Advance last talk line at t = 1000
    expect(guard.shouldAllowAccept('talk', false, 1000)).toBe(true);

    // Choice box appears right away at t = 1010
    guard.syncScope('choice', 1010);

    // Still holding Space from talk -> MUST NOT trigger choice
    expect(guard.shouldAllowAccept('choice', true, 1020)).toBe(false);
    expect(guard.shouldAllowAccept('choice', true, 1600)).toBe(false);

    // Player releases Space and immediately presses Space on choice (well within pressGuardMs!)
    guard.onAcceptKeyUp();
    expect(guard.shouldAllowAccept('choice', false, 1050)).toBe(true);

    // Rapid nested choice -> choice fresh presses are NOT delayed by talk protection
    guard.onAcceptKeyUp();
    expect(guard.shouldAllowAccept('choice', false, 1080)).toBe(true);

    // Holding Space on nested choice is still blocked
    expect(guard.shouldAllowAccept('choice', true, 1500)).toBe(false);
  });

  it('re-applies open protection when transitioning from choice back into talk', () => {
    const guard = new TalkAdvanceGuard();
    guard.syncScope('choice', 500);

    // Player confirms choice at t = 1000
    expect(guard.shouldAllowAccept('choice', false, 1000)).toBe(true);

    // NPC reply opens at t = 1015 while Space is still held or tapped again quickly
    guard.syncScope('talk', 1015);

    // Rapid tap right after choice does not swallow the newly opened reply
    guard.onAcceptKeyUp();
    expect(guard.shouldAllowAccept('talk', false, 1100)).toBe(false);

    // After pressGuardMs from talk open, press succeeds
    expect(guard.shouldAllowAccept('talk', false, 1015 + pressGuardMs)).toBe(true);
  });

  it('protects line 1 when Space was held down starting from world interact', () => {
    const guard = new TalkAdvanceGuard();
    guard.syncScope('world', 0);

    // Interact with NPC at t = 1000
    expect(guard.shouldAllowAccept('world', false, 1000)).toBe(true);
    guard.syncScope('talk', 1020);

    // Early OS repeat before holdDelayMs after talk opened is blocked
    expect(guard.shouldAllowAccept('talk', true, 1020 + holdDelayMs - 50)).toBe(false);

    // Once holdDelayMs elapses after talk appeared, continuous advance starts
    expect(guard.shouldAllowAccept('talk', true, 1020 + holdDelayMs)).toBe(true);
  });
});
