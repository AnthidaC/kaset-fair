@echo off
chcp 65001 >nul
title WoodLaser Studio - ออกแบบพวงกุญแจไม้เลเซอร์
cd /d "%~dp0"

if not exist "node_modules" (
  echo [1/3] กำลังติดตั้งแพ็กเกจครั้งแรก...
  call npm install
  if errorlevel 1 (
    echo ติดตั้งแพ็กเกจไม่สำเร็จ กรุณาตรวจสอบ Node.js และอินเทอร์เน็ต
    pause
    exit /b 1
  )
)

if not exist "dist" (
  echo [2/3] กำลังสร้างไฟล์เว็บแอปสำหรับใช้งาน...
  call npm run build
  if errorlevel 1 (
    echo สร้างไฟล์ไม่สำเร็จ
    pause
    exit /b 1
  )
)

echo [3/3] กำลังเปิด WoodLaser Studio...
start "" http://localhost:3000
call npm start
pause
