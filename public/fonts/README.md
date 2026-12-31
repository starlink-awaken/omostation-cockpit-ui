# Locally supplied fonts
The UI uses Inter for its existing sans-serif design tokens. This is the unmodified Inter variable WOFF2 from the [official v4.1 release tag](https://github.com/rsms/inter/tree/e3a3d4c57d5ecc01453a575621882a384c1995a3/docs/font-files), pinned commit `e3a3d4c57d5ecc01453a575621882a384c1995a3`.

- `InterVariable.woff2`: upstream `docs/font-files/InterVariable.woff2`, SHA-256 `693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3`.
- `Inter-OFL.txt`: upstream `LICENSE.txt`, SIL Open Font License 1.1, SHA-256 `262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a`.

The font is served from the application's own static assets and the existing system font fallback remains. The previously requested Outfit font was unused by the UI and is not included. No font CDN request is needed to render the application. For a font update, verify the upstream release, include the license and update the expected digest in the offline asset check.
