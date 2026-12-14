ARCHERY TRAINER (phone web app)

1) Put this whole folder on any HTTPS web host (the camera only works over HTTPS).
   Easiest: GitHub Pages
   - create a new public repo, upload all files from this folder (keep the folders lib/, icons/)
   - Settings > Pages > Deploy from branch (main, /root)
   - open https://<your-name>.github.io/<repo>/ on the phone
2) Open the link on the phone, tap "Start camera", allow the camera.
   First start needs internet (downloads the pose model, then it is cached).
3) Android Chrome: menu > "Install app" / "Add to Home screen".
   iPhone Safari: Share > "Add to Home Screen".
4) SET = record your reference shot, LIVE = compare shots, STOP, REPLAY.
5) Data tab: tap the Ring column after each shot (? > 10 > <10), then
   "Export shots_log.csv" (share to Drive / email / Files).

Optional offline model: put pose_landmarker_lite.task into models/ (the app tries it first).
Data is stored only on the phone (localStorage/IndexedDB). Export regularly.
