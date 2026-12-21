/**
 * Fired on `window` when the browser's Back (a stray swipe-back gesture, the Android back button or
 * a mouse back button) would leave a running game. The router keeps the player in the game and the
 * game treats it as its own "back" command (close the top panel, else open the system menu).
 */
export const BACK_GESTURE_EVENT = 'jyx3:back-gesture';
