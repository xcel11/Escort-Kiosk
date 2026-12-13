# Escort badge kiosk

A local app for a single workstation and the rf IDEAS WAVE ID / pcProx reader labeled RDR-6082AKU. The app uses USB keyboard mode with an Enter suffix. Badge IDs identify employees in the log.

## Set up the reader

1. Plug the reader into the workstation. Open a plain-text editor such as Notepad and tap a badge.
2. Verify that the reader types one badge ID and moves the cursor to the next line. Repeat with a second badge to verify that the IDs differ. If the output lacks Enter or the reader does not type, check the keyboard output and suffix settings in the rf IDEAS configuration utility for your reader.
3. Use the same reader output configuration consistently, including any facility code your organization uses to distinguish badge IDs.

## Start the kiosk

1. Extract the ZIP into a writable folder and install Python 3.10 or newer.
2. Open a terminal in the extracted folder. On Windows run `py kiosk.py`. On macOS or Linux run `python3 kiosk.py`.
3. On that same workstation, open http://127.0.0.1:3000 and keep the page visible. If the port is occupied, start the app with `--port 3001` and open that port instead.

## Record an escort

Click the badge input if it has lost focus. The employee being escorted taps first. Once the prompt changes, the escorter taps a different badge. Wait for the saved message before starting another pair. For a manual test, type two distinct sample IDs such as `000101` and `000202`, pressing Enter after each.

Each scan is saved immediately. A pending escortee survives a browser refresh or server restart. **Cancel transaction** closes an unfinished pair and preserves its first scan in the log. **Download CSV** exports all records. The UI shows local time and the CSV uses UTC. When importing the CSV in a spreadsheet, set the badge columns to text to retain leading zeros.

The default database is `escort-log.sqlite3` beside the program. To back it up, stop the server with Ctrl+C and copy the database file. Use `--database path/to/file.sqlite3` to choose another database. Keep the workstation under your organization's normal access controls since the log and export contain badge IDs.

## Hosted kiosk

The hosted version uses the same interface and a separate hosted database. Open the hosted URL in a browser on the workstation connected to the reader and click the badge input to start. Use one active scanning workstation per hosted log.

The Sites build uses Node.js 20 or later. Run `node hosted/build.mjs` to generate the Worker and database migration package in `dist/`.
