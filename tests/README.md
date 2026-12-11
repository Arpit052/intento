# Tests

End-to-end tests that load Intento into a real headless Chrome and click through it like a person would.
Web pages such as YouTube and Spotify are replaced with small stand-in pages, so the tests run offline.

```bash
pip install playwright
CHROME=/path/to/chrome ./tests/run_all.sh   # CHROME defaults to /usr/bin/google-chrome
```

| File | What it checks |
|---|---|
| `test_main_flow.py` | Intent capture, time box, the YouTube question, "Take me back", allowed sites expiring, Shorts, breaks, check-ins and their adaptive timing, the no-intent card, the reflection page, settings |
| `test_bug_fixes.py` | Same-tab "Take me back", break counting, check-ins on the new tab page, settings applying mid-session, the on-track rate, cards not interfering with each other |
| `test_time_box.py` | Custom time box, the help panel, validation |
| `test_on_off.py` | The on/off switch in the popup, settings and new tab; timed pause; timers moving forward while off |
| `test_spotify_and_migration.py` | Spotify on the default list, the update migration, "yes" twice allowing a site for the session |
| `test_fullscreen_and_fonts.py` | Check-ins during fullscreen video; fonts only loading when something is shown |
| `test_background.py` | Data from older versions, notifications when the browser is in the background |

Each line of output is `PASS` or `FAIL` followed by what was checked.
