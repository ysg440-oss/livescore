@echo off
cd /d c:\site\livescore
"C:\Program Files\nodejs\node.exe" build.mjs > data\daily.log 2>&1
"C:\Program Files\nodejs\node.exe" nba.mjs >> data\daily.log 2>&1
"C:\Program Files\nodejs\node.exe" draw.mjs >> data\daily.log 2>&1
"C:\Program Files\nodejs\node.exe" mid.mjs >> data\daily.log 2>&1
"C:\Program Files\nodejs\node.exe" combo.mjs >> data\daily.log 2>&1
"C:\Program Files\nodejs\node.exe" backtest.mjs >> data\daily.log 2>&1
"C:\Program Files\nodejs\node.exe" betman.mjs >> data\daily.log 2>&1
"C:\Program Files\nodejs\node.exe" publish.mjs >> data\daily.log 2>&1
