Vocal Studio Web - how to open

1. Do not open the .bat file inside VS Code.
2. Right-click START HERE - Vocal Studio Web.bat, then choose Open/Run.
3. If Windows opens it in an editor, open PowerShell in this folder and run:
   powershell -ExecutionPolicy Bypass -File ".\START_HERE.ps1"
4. Browser will open: http://localhost:8787
5. Use Add Video to preview a video.
6. Use Import SRT to edit subtitles.
7. Use Export SRT/TXT/VTT to download output.
8. Use Whisper Local to transcribe uploaded video/audio.
9. Use Generate TTS to create voice MP3 files from subtitle rows.
10. Use Export Video to create an MP4 with subtitles.

Important:
- Whisper model downloads the first time you use it, so internet is needed once.
- TTS uses edge-tts, which also needs internet while generating voice.
- FFmpeg is detected from HitPaw Edimakor on this machine.
- On this computer, the AI backend is already installed in work\ai_env.
- For another computer, install Python 3.12, Node.js, FFmpeg, then run Install AI Backend.bat.
