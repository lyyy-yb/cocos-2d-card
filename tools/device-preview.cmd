@echo off
rem 真机预览：打包上传到微信 CDN 并生成扫码二维码（预览包有有效期，过期重跑本脚本）。
rem 用法： tools\device-preview.cmd  [工程目录]
setlocal
set "PROJ=%~1"
if "%PROJ%"=="" set "PROJ=%~dp0..\app\build\wechatgame"
set "CLI=C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"
set "OUT=%TEMP%\sgcity-preview-qr.png"
if not exist "%OUT%" mkdir "%TEMP%" 2>nul
echo 工程: %PROJ%
echo 二维码: %OUT%
"%CLI%" preview --project "%PROJ%" --qr-format image --qr-output "%OUT%"
if exist "%OUT%" (echo [OK] 二维码已生成: %OUT%) else (echo [提示] 未拿到二维码文件，看上面日志里的二维码地址)
