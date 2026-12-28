# T.W.T.P.B.

Two things live here:

- `src/`: the C++ source of the original (2007-2015). It cannot be built, the engine is missing. **It is the
  specification of the web version; do not change it.**
  One exception, asked for by Tobias: a commented-out example command line with a login was removed from `TWTPB.cpp`.
  Do not put it back.
- `docs/`: the web version, played at https://h0bb3.github.io/twtpb/. GitHub Pages serves `docs/` on `master`, so a
  push to `master` is a release.

## Decisions

- **Faithful first.** Levels, enemies, bullet patterns, bosses, abilities, score, pictures, sound and texts are those
  of the original. When in doubt, read `src/`. Do not "improve" the game or its (intentionally pompous) English.
- No new limits: nothing the original could do is locked, shortened or asked for.
- **Plain ES modules and WebGL 2, no build step, no dependencies.** What is in `docs/` is what runs.
- **Fixed step of 1/480 s for the rules** (`STEP` in `view/gamecontroller.js`). The original ran one step a frame, at
  hundreds a second. Guns only fire on a whole step and lose what is left of the time, so with 1/120 s the fastest
  patterns (bosses 5 and 9) and Rapid Fire became 10-25 % slower. The picture is drawn every frame, between two steps.
- The world is 800x600, as in the original, and is always shown in 4:3.
- What the original gave in pixels of the window (width of beams, speed of the background) is for its default window,
  1024 wide: `PIXEL` in `gameview.js`.
- The gamepad is laid out as in the original (right stick, X Y B A for the abilities); the left stick works as well.
- The random numbers of the rules start from the clock, as in the original. Tests give their own seed.
- The folder is `docs/` and not `web/` because Pages can only serve the root or `/docs` of a branch.
- Visits are counted by GoatCounter (since 2026-12-28, t1442: Tobias wants visits as a basis for what to work on): the last tag in
  `<head>` of `docs/index.html`. No cookies, no personal tracking, a fixed path (`/twtpb/`), a version pinned with `integrity`,
  and nothing from localhost. It is the only thing from another site; without a network the game does not miss it. The tests stop
  the request (`browser.py`).
- Publishing: this is Tobias' own project. Whoever works on it publishes (merge, push, Pages) without asking each time,
  as he has decided for his own projects (circus memory m100).

## Where things are

- `docs/js/model/`: the rules, without any drawing. `model.target` is told what happens (IEventTarget.h).
- `docs/js/view/`: `gfx` (WebGL, the .fx shaders), `gameview` (GameView.cpp, ViewCore.cpp), `text`, `audio`, `input`,
  `menu` (Menu.cpp), `gamecontroller` (GameController.cpp, ViewManager.cpp).
- `docs/js/main.js`: loading, splash, loop. `docs/js/store.js`: settings, unlocked gates and scores in `localStorage`,
  and as JSON out and in.
- `docs/assets/` is made by `tools/convert_assets.py` from the `data` folder of the original, which is not in this
  repository (Tobias has it). Do not edit the files by hand.
- `docs/sw.js` (told what to do by `docs/js/offline.js`) and `docs/manifest.webmanifest` make the game installable and playable
  without a network. **After every change in `docs/`: `python tools/update_sw.py`**, which writes the files and their hashes in
  `sw.js`; the tests in a browser do it by themselves, so commit what they change. It is not a build step: online the game runs
  without it, but offline it is then an old release, or none for who is new. `icon-192.png` and `icon-512.png` are made from
  `icon.png` by `tools/make_icons.py`.

## Facts that are easy to miss

- The content is that of the last version (2011-2015): the ship is red and shots have tails. The trailer and the
  screenshots are older: blue ship, round shots. The screenshots are also squeezed, 16:10 shown as 4:3.
- `sumo.obj` was changed by accident in 2017; the converter takes the one in `player - kopia`.
- `standard.fx` in the last data folder is a debug version without light. The one from 2011 is what is ported.
- `(0.93, 0.94, 0.94, 1.0)` without `float4` in the .fx files is a comma expression: its value is 1.0.
- Bosses' time runs three times as fast for a player who does not shoot. That is a rule, and one way to the other
  ending: finish the game without hurting anyone.
- The first level has two pages before it (an ability and a message), and the message takes two clicks.
- The cloud gun of boss 6 is never reset in C++, so its first wait was whatever was in memory. Here it is the 7 s that
  its `Reset` says.
- Level 10 has no waves, only the boss.
- The original shows long lines of the briefing cut off at 800x600; here they are wrapped. So is the epilogue, and the
  credits follow the height it gets; the original had them at a fixed place, with the logo on top of the last lines.
- When one of two held mouse buttons is let go, Chrome sends `pointermove`, not `pointerup`. `Input` therefore follows
  `buttons` in every mouse event, and does not take a `pointerup` to mean that all of them are up.
- Fingers use the codes of the mouse (`Mouse0`, `Mouse2`), so `Input` keeps apart who holds what (`mouseButtons`, `touches`):
  neither may let go of what the other holds. What is held when the window loses the focus is spent, not released: the mouse still says that
  the button is down when it comes back, and letting go of it then would press Continue.
- Ctrl is the ability by default, so Ctrl or Alt with another key is only the browser's (Ctrl+R, Alt+Left) when the game
  has no use for that key: `Input.isBrowsers`. While playing, what is bound stays the game's: Ctrl+S is the next ability.
- A gamepad that goes away while playing pauses (`Input.onPadLost`), also when another is left. What is held when one comes
  back means nothing until it is pressed again: a loose cable must not press Continue. Without the focus no gamepad is seen,
  and that is not a loss. While playing the same gamepad is read all the time; in the menu any that is pressed takes over.
  Start pauses, and goes on from the first page of the menu only; further in it is a button like the others.
- A hidden tab may come without a `blur` (another tab by keyboard, a locked phone), so `visibilitychange` lets go of everything as
  `blur` does, in `Input` also while the game is loading. No frames come while hidden: what must happen then is done in the listener.
- The screen is kept awake (`ScreenLock` in `main.js`) only in `State.Playing` and not paused: menus and briefings may go dark.
  The browser may let go of it by itself; it is then asked again after 10 s, not every frame.
- The keyboard of a phone covers the page without a `resize` of the window. `fit` puts `--top` and `--height` from `visualViewport`
  on the page, and `#surface` and `#name` follow them. When zoomed in they are not used, or zooming would shrink the picture.
- M turns all sound off and on (`Audio.setMuted`), by the gain that everything goes through and never by the volumes of the
  settings, and only until the page is closed. The original had no such key, so a control that is set to M goes first, and
  only the button in the corner tells of it. Raising a volume in Options turns the sound on again.
- Alt+Enter turns fullscreen on and off (`Input.onFullscreen`), also in the splash and while paused. That Enter is never
  held, so it presses nothing in the menu; in the name field (a form) it is left alone. Alt is down before the Enter
  comes, so Alt set as the fire button chooses nothing in menus and briefings (`Input.confirmKey`). The original had the key
  only as far as Windows gave it, so it is not one of the controls.
- The `?` button and key open the help box (`view/help.js`), which the original did not have. It shows the controls as
  they are set. While it is open a game is paused and nothing on keys or gamepad presses anything (`Input.isCovered`; the
  gamepad is still read, or its pages of the menu would close). What is held when it closes, also a mouse button dragged
  out of it, is spent until let go; the button and the box keep their pointer events from `Input`. The button is in the page's corner, faint while playing and hidden then
  if it would lie on the picture. A control set to the `?` key goes first, and in a name it is not a help key.
- Sound and fullscreen have buttons beside the `?` (`view/corner.js`), for fingers and the mouse. They read how it is every
  frame, so M, Alt+Enter, Options and the browser need not tell them. They come when the game is loaded, and unlike the `?`
  they are hidden also in menus if they would lie on the picture or the name field. The three stand in a column where the
  room is beside the picture (at 1440x900 there are only 120 px) and in a row where it is above; upright on a phone the
  picture starts below them, also under a notch in fullscreen.
- **Progress & scores** in the help box (`view/savebox.js`) takes what is saved to another browser as JSON: `exportData` and
  `parseImport` in `store.js`. A save replaces everything, it is not merged. A score that the game could not have made
  refuses the whole save; a setting that makes no sense is only its default. `unlockedLevels` is the number of the last
  open gate from 0, so at most `MAX_LEVELS - 1`, and the line for the player says one more. Loading works also before the
  game is there, so it changes `saved`, `settings` and the list of scores in place, and the model when there is one. Raise
  `VERSION` only when old saves cannot be read any more; a new setting needs just a default and a line in `cleanSetting`.
- The box's **Close** has `autofocus`, so that Enter and Space close it and do not open Progress & scores or take a screenshot. `?` in its text field is a letter.
  Scores that are loaded while the name is asked for may leave no place for the new one. The game is then in `GameOver`, which has the
  mouse, so `lockPointer` does nothing under the box.
- **Save screenshot (PNG)** in the help box (`#shot` in `index.html`, `help.js`, `main.js`) redraws synchronously without advancing time or reading input (`controller.drawStill` / `splash.frame(0)`) and composites `#game` (WebGL) and `#text` (2D) onto an offscreen canvas before `toBlob('image/png')`. When paused in `State.Playing` at the root pause menu (`menu.main === Main.None`), it draws the gameplay HUD instead of the pause overlay (without the touch `❚❚` icon) so clean gameplay can be captured also on screens where `?` is hidden during play, then immediately restores the pause overlay behind `#help`. Because `controller.time` keeps running while paused, entering pause in `State.Playing` snapshots that clean gameplay frame immediately (`pausedShot` in `main.js`) so explosions, debris, missile trails and hit flashes are preserved; the snapshot is dropped on unpause or context loss. While loading, without WebGL 2, or while the WebGL context is lost, the button is disabled.
- The name field (`#name`) is only for touch. It takes its own keys: `Input` ignores what is pressed in a form.
- "Surrender to the Heretics" closed the program; a page cannot close itself, so the splash is shown again.

- Chrome can lose the WebGL context for a second just after it has started. The game then waits and makes everything
  again (`Gfx.restore`), so everything on the graphics card must be made through `Gfx.keep`. `#status` says so meanwhile;
  it is hidden, never removed. The context can also be lost while loading and still be away when the game is there.
- A file that does not come gives **Try again** (`#retry`), which reads only what is missing. `loadAssets` therefore puts
  nothing on the graphics card until all files are there. The next try goes past the cache of the browser, which keeps a 404
  (`Files`); `tab.route` in Playwright turns that cache off, so the test of it uses the server. While the button is shown `Input.isAway` leaves the keys to the
  browser, and `spendAll` afterwards keeps the click from skipping the splash.
- If a script does not come, `main()` never runs, so the inline script of `index.html` shows the same button until `main()` has
  set `isStarted`. It reads `main.js` and all that it imports again, past the cache (`location.reload()` alone would get a
  remembered 404 back), and reloads the page only when all are there. It finds the imports by `from './file.js'`: keep them
  written like that. `#stage` has its size in the CSS too, or the line would be cut away before `fit()` has run.
- A music track that did not come is read again when the browser is `online`, or once each time it is to be heard. The two level
  tracks may therefore come at different times: the late one starts at the place where the other is (`since` in `audio.js`).

- **`sw.js` never gives a page scripts of two releases.** Scripts come from the network first, and each is compared with the hash of
  the one kept here. The first that does not come (or not in 4 s) makes all the others come from what is kept; the first that is
  another makes all come from the network, and then one that does not come gives Try again. `assets/` come from what is kept,
  unless the server's `sw.js` says that they are other there.
- A file is kept only if its hash is that in `sw.js`: GitHub's servers may give old and new files for a while after a push.
- A new worker takes over when a page has started the game (`keepOffline`, last in `main()`) and there is no other page, or else
  when all are closed, as browsers do. A release that does not start may thus replace the good one that is kept.
- `keepOffline` asks for a new release itself (`update()`): `register()` does not, and Chrome alone may take minutes on a busy machine.
  It then waits 5 s before the new worker is asked to take over: when the old one is busy just then (the music is read), Chrome 159
  often leaves the new one waiting until the page is closed. That does no harm, for online the page is of the new release anyway.
- Music is not a part of the installation. The page tells which tracks it could play, and those are kept: Ogg, or AAC in older
  Safari, also when they came late. It tells a worker that waits too.
- Requests with `cache: 'reload'` (Try again) pass `sw.js` by. h0bb3.github.io has other games: only caches that begin with
  `twtpb-` are ours.
- Chrome's memory cache gives a page its scripts without asking the worker for as long as `max-age` says (10 minutes on Pages), so
  `sw.js` sends them on with `no-cache`.
- In a worker, read each answer to its end before waiting for the others: Chrome lets no more requests out while some are
  unread, and the installation then hangs without an error.
- `docs/** -text` in `.gitattributes`: with other line ends the hashes in `sw.js` would be wrong.

- NVIDIA's OpenGL (Chrome on Linux) dropped whole layers from two frames of three with `antialias: true`: the rift, the
  glow, the icons. `canAntialias` in `gfx.js` turns it off there only; Direct3D, Vulkan and Intel draw every frame right.
  A picture of one frame does not show it: `tests/test_flicker.py` draws the same moment 150 times.

- Known and left: while GitHub still gives old files with status 200 after a push, a page may get scripts of two releases from the
  network, as without `sw.js`. Refusing them by their hash would stop the game for all if `update_sw.py` was forgotten.

## Tests

Python 3 with `playwright`, `pillow` and `numpy`, and Chrome. Run all of them before a push:

    python tests/test_model.py              # plays the rules through all levels, two loops (a minute)
    python tests/test_ui.py [folder]        # mouse, keyboard, touch and gamepad, from the menu to the highscores
    python tests/test_screenshot.py [folder]# saving 4:3 PNG screenshots from the help box on desktop and mobile
    python tests/test_pwa.py [folder]       # installing, offline, a new release, and a network that is slow or broken
    python tests/test_flicker.py [args]     # one moment drawn 150 times; args go to Chrome
    python tests/shots.py <folder> [name]   # pictures of every level and boss, to look at

In `test_ui.py` the time of the game goes by its frames (`CLOCK`), and `Player.wait` waits for those too, so a busy machine makes
the tests slow and not red. The splash nearly stands still until a test presses something. For what the browser does in its own time
there is `Player.until`; do not add a longer wait instead. A ship that was just lost takes no input for 3 s: make it invulnerable
in a test that steers for long.

All but `test_pwa.py` run without the service worker (`browser.py`): it asks for files of its own, and they count requests.

To play it here: `python -m http.server -d docs` and open http://localhost:8000.
