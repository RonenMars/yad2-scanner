# Investigate Telegram Bot 409 Conflict

The Telegram bot (`bot.py`) is generating a continuous stream of `409 Conflict` errors from `getUpdates` — visible in `app_log` in Neon at ~10 warnings/minute:

```
WARNING yad2.bot telegram getUpdates -> 409 {"ok":false,"error_code":409,"description":"Conflict: terminated by other getUpdates request"}
```

A 409 from Telegram's long-polling means two bot instances are calling `getUpdates` simultaneously with the same token. Investigate why:

1. Check how many "Yad2 Bot" Task Scheduler tasks exist and whether any are overlapping (`schtasks /Query /TN "Yad2 Bot" /FO LIST /V`)
2. Check if `api.py` also starts a polling loop (it shouldn't — it uses webhook mode)
3. Check `bot.py` for any code path that could start two polling threads
4. Check `reschedule-bot.ps1` to see if it starts the task immediately AND leaves a previous instance running
5. Look at `bot.py`'s `__main__` crash/restart logic — if the Task Scheduler restarts the task on failure before the previous process exits, you'd get two instances

The project root is `C:\Users\PC\Desktop\dev\yad2-scanner`. Python venv: `.\.venv\Scripts\python.exe`. Read `CLAUDE.md` and `bot.py` before investigating.

Once the issue is identified and fixed, delete this file and commit the deletion.
