# Claim test

Answers one question: can our app get a user's wallet address, so they can claim their ship? It sends nothing and never asks for a passphrase.

1. Deploy this folder as a static site on a public HTTPS address.
2. Register an app for that address in Pi Developers and verify the domain with `/validation-key.txt`. Claude Code can do this through the Pi connection. Staging or Production is permanent for each app. Production is the closer match, because the stakes are on Mainnet.
3. Open the app in Pi Browser and tap the yellow button.
4. Close Pi Browser, reopen it and run the test again. This shows whether saved data lasts.
5. Copy or screenshot both results.

"Unauthorized app." means Pi has not approved the app for that call. "0 stakes" with an address still counts as a pass.

It has been tested against pretend Pi responses only, not in Pi Browser.
