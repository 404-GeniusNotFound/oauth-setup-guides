# Verification log

Checked on 2026-12-23.

## Result

`npm run check:library` found 156 of 156 quotes on 27 live pages across the 6 guides. That shows that the quoted words are on the cited pages.

`npm run review:library` then asked `gemini-helium` whether the quotes support the claims. It rejected 8 claims. Each was given better evidence, narrowed, or marked uncertain, and the changed guides were reviewed again. It still notes small details that some sources leave out.

## Live generation

Run with real Gemini models on apps outside the library: Google Calendar, YouTube, Google Drive and Microsoft Outlook. One Google Drive run went through the website in a browser. The development sandbox could only open some sites, so apps documented elsewhere were not tried there.

| Model, app | Claims sourced | Claims uncertain |
| --- | --- | --- |
| `gemini-helium`, Google Drive | 25 | 2 |
| `gemini-helium`, Microsoft Outlook | 18 | 8 |
| `gemini-3.8-flash`, Google Drive | 14 | 7 |

## Tested against the provider

| Request | Response | What it shows |
| --- | --- | --- |
| Gmail API profile, no credentials | 401, "Expected OAuth 2 access token" | OAuth is required |
| `oauth2.googleapis.com/token` with a made-up client | 401 `invalid_client`, "The OAuth client was not found." | The token URL is right, and what a wrong client ID looks like |
| Gmail API discovery document | 12 scopes that Google's scope guide does not list | Their review level is unknown, so the guide warns about them |

On December 24, 2026 the app's own check (`npm run probe`) sent a made-up client to the token URL of every shipped guide that has one.

| Provider | Answer |
| --- | --- |
| Gmail, Notion, Zoom, Dropbox, Airtable | `invalid_client` |
| LinkedIn | `invalid_request`, authorization code not found |
| Microsoft Outlook | `invalid_grant`, malformed request |
| Discord | 400, the client ID has the wrong format |
| HubSpot | `invalid_request`, unknown auth code |
| Calendly | `invalid_request`, missing `code_verifier`. This confirms that PKCE is required |
| Raindrop.io | HTTP 200, "client_id or client_secret is invalid" |
| GitHub | No OAuth error came back, so it proves nothing and the guide does not say Tested |

This shows that the addresses are live OAuth endpoints. It does not test a real app, a login or a review.

## Corrected by the sources

| Common belief | What the source says |
| --- | --- |
| Discord reviews bots at 100 servers | Since June 10, 2026, privileged intents need review above 10,000 reachable users |
| GitHub OAuth tokens do not expire | Apps registered from January 5, 2027 only support expiring tokens |
| Any Gmail access needs a security assessment | `gmail.send` is "sensitive", not "restricted". The assessment is described for restricted scopes |
| Public Notion integrations need review | Only a Marketplace listing does, and listing is optional |
| LinkedIn always needs partner approval | Sign-in and posting as a member are self-serve. Company pages need review |

## Problems the checks caught

- Google served one page in machine-translated Portuguese when the request named no language. Its quotes failed. The checker now asks for English.
- The first live guides were almost all "Uncertain": the reviewer saw one bare quote and rejected any claim with an extra detail. It now sees the surrounding text and can answer "mostly".
- Quotes from numbered lists failed because of the numbers. The quote check now ignores list markers.
- A headline repeated a waiting time that no source supported. Headlines are now written from surviving claims only.
- Asked for Markdown, Google returns the same page with different spacing. The quote check now ignores spaces before punctuation.
- Setup details first used one quote for the URLs, scopes and token lifetime together. Each now has its own evidence.
- Requests to GitHub's OAuth endpoints were answered by the development sandbox's proxy, not by GitHub. They were thrown out, so GitHub has no "Tested" claims.

## A real setup: Raindrop.io, December 25, 2026

An OAuth app was registered by following the generated guide. Claude Code worked in the author's browser and ran the test. The author signed in, handled the client secret and approved the permission screen.

| Guide or docs said | What happened |
| --- | --- |
| Console link, create an app | Right. The app was usable at once |
| Nothing about terms | The API terms must be accepted first |
| Configure a redirect URL | It does not save until Description and Site are filled in. Until then sign-in fails with "Incorrect redirect_uri" |
| No scopes mentioned | The permission screen asks for full access to the account |
| Docs: send the token request as JSON | A form-encoded request worked too |
| Docs: a bad code returns 400 | It returned HTTP 200 with an `errorMessage` |
| Access tokens last two weeks | Right: `expires_in` was 1209599 seconds |
| Docs: 120 requests a minute | The API's `x-ratelimit-limit` header said 240 |

Refreshing gave a new access token and the same refresh token, and the old access token still worked right after. Not tested: connecting someone else's account, or how the app behaves with many users.

These results were added to the shipped guide by hand. The live pipeline cannot find them, because they are not in the docs.

## Who did the live-guide checks

Claude Code compared each of the seven live guides below with the provider's public documentation. Apart from the Raindrop.io setup above, no developer console was opened and no OAuth app was registered. The guides were run again after each fix, so they show what the app can do on apps it was improved with. The first Dropbox, HubSpot and Airtable guides are the ones that show an unprepared result from a nearly final version.

## Live guide compared with the docs: Calendly, December 23, 2026

Generated with `gemini-3.5-flash-lite` and compared with Calendly's developer documentation.

| Attempt | Result |
| --- | --- |
| First guide | URLs, PKCE and steps right. Missed the token lifetime and redirect rules, linked to the docs home page as the console, and marked "no approval" as Sourced without proof |
| Next attempt | Stopped: Gemini answered 503, high demand, after three retries |
| Final guide | Console link, URLs, scopes, two-hour access tokens, single-use refresh tokens, redirect rules, separate Sandbox and Production apps, PKCE and rate limits all match the docs |

What changed in between: the app asks once for gaps before writing, opens a token page itself if no lifetime was found, asks for a quote about approval before saying none is needed, rejects console links that were not on a page it read, and repairs quotes credited to the wrong page. The final guide reused the research saved from an earlier run, so these fixes were tuned on Calendly and still need a test on other apps.

On December 24 the guide was generated again with the later fixes. The first result lost the token lifetime: the search for approval pages matched "form submissions" and used up the page limit. Pages opened by code now have their own limit, and the lifetime check needs the time and the token in one sentence. The guide shipped in `data/checked` is the one after that fix.

Calendly's pages mention no review of OAuth apps, and none says outright that there is no review. The guide says "None found, not confirmed".

## Live guide compared with the docs: Zoom, December 23, 2026

Chosen because Zoom reviews public apps. Same model, compared with Zoom's developer documentation.

| Attempt | Result |
| --- | --- |
| First guide | Wrong and marked Sourced: it gave "3 to 4 business days" as the public review time. Zoom says that about sharing a beta app |
| Later attempts | Missed Composio's managed Zoom app because the address zoom.us was looked up as "zoom_us". One headline called the beta wait unconfirmed instead of the public one |
| Final guide | URLs, one-hour access tokens, 90-day refresh tokens, public review stages, beta approval in 3 to 4 business days, domain verification and the Composio shortcut match the docs. Public review time: "Not confirmed", because Zoom gives none |

What changed: the second model call now sees the page and heading each quote sits under, and is told that a rule about one thing does not back a claim about another. The app opens the "create an app" page if the model skips it, and the headline is told which wait it is describing.

The final guide leaves out that creating an app needs the account owner, an admin or the "Zoom for developers" role, and that sharing a beta app needs security documents such as scan results.

## Live guide compared with the docs: Raindrop.io, December 23, 2026

Chosen as a small app with short docs, to see whether the guide admits what it cannot find. Same model.

| Attempt | Result |
| --- | --- |
| First guide | No wrong claim marked Sourced. It rejected the correct token URL because the quote check drops underscores, said there are no scopes when the docs only leave them out, and missed the ban on competing products |
| Final guide | Console link, URLs, two-week access tokens, test tokens, the 120 requests a minute limit and the ban on competing products match the docs. Approval: "None found, not confirmed". Scopes: "No specific scopes are mentioned" |

It does not say that Composio connects to Raindrop.io with an API key instead of OAuth, though the toolkit page it read does.

## Live guide compared with the docs: Microsoft Outlook, December 24, 2026

Chosen because a customer's admin often has to approve, and typed as a name instead of an address. Same model.

| Attempt | Result |
| --- | --- |
| First guide | Right that an admin must approve when a company restricts consent. Missed that users cannot approve most newer multitenant apps from unverified publishers when risk-based step-up consent is on. A note gave "a few business days" for verification, which was on no page |
| Second guide | Found the publisher rule, but left the authorize and token URLs empty |
| Final guide | URLs, 60 to 90 minute access tokens, admin approval, publisher verification and the partner account it needs match Microsoft's docs |

What changed: Microsoft and Google products share a sign-in system whose rules their own pages rarely link to, so `src/search.js` lists those official pages. The app opens a page with the authorize URL if none was read, drops waiting times from notes when no page states them, and shows the source's own sentence when the model turns "users can't" into "users see a warning".

The final guide leaves out the 90-day refresh token lifetime. Its note says publisher verification "takes minutes", which Microsoft says only of developers who already meet the requirements.

## Live guide compared with the docs: Dropbox, December 24, 2026

Run with no preparation, to see what a reviewer would get. Same model.

| Attempt | Result |
| --- | --- |
| First guide | Right about the 500-user cap, the two-week deadline after 50 users, production review and "a few business days". The token URL was only a path, `/oauth2/token` |
| Second guide | Full token URL, but it read other pages and lost the review time |
| Final guide | Both are right, along with four-hour access tokens, the name rules and the Composio shortcut |

What changed: half an address is completed from a page that prints it in full, or left out, and the app opens a support or review page if no page read says how long a review takes. The model does not choose the same pages every time, so two runs for one app can differ.

## Live guide compared with the docs: HubSpot, December 24, 2026

Run with no preparation. Same model.

| Attempt | Result |
| --- | --- |
| First guide | Right about the listing review within 10 business days, three active installs before listing, the 10-account limit for private apps, 30-minute access tokens and the dated token URL. Two mistakes: it listed "does HubSpot review apps?" as unknown although it had answered that, and its console link was a docs page |
| Final guide | Both are fixed and the rest still matches |

The final guide calls the Composio shortcut uncertain because the model gave no quote for it, though the toolkit page says that managed OAuth is available.

## Live guide compared with the docs: Airtable, December 25, 2026

Run on the deployed site with no preparation. Same model.

| Attempt | Result |
| --- | --- |
| First guide, 50 seconds | Nothing wrong marked Sourced, but thin. It had no authorize URL, token URL or token lifetime, and said so |
| Final guide | URLs, 60-minute access tokens, 60-day refresh tokens, PKCE, redirect rules, the rate limit, and the support email, privacy policy and terms needed before other users can connect all match the docs |

What changed: Airtable builds its docs in the browser, so the pages looked empty. The app now tries the Markdown copy that many docs sites keep at the same address plus `.md`, and looks for `llms.txt` under `/developers` and `/docs`.

The scopes are right but marked Uncertain, because the quote given for them was not on the cited page.

## Could not verify

- How long LinkedIn's and Discord's reviews take. Neither gives a duration on the pages read.
- What Google's security assessment costs, and the exact size of its user cap.
- That GitHub never reviews OAuth apps. Its steps mention no review, but nothing says so outright.
- Whether Plausible's Stats API needs a Business plan. The docs source suggests it; the pricing page was not read.
- Anything visible only inside a signed-in developer console, except Raindrop.io's.

## Final live check: Todoist, December 25, 2026

Todoist was generated once on the hosted app, as a reviewer would do it. It took 112 seconds, including about 50 seconds of waiting while the AI service was busy.

| Found | Result |
| --- | --- |
| The verdict said a 10 business day review stands between the developer and the general public | Wrong. Todoist says certification is optional and mainly gives an integration more visibility |
| Token URL | Tested: `invalid_client` |

What changed: when the provider's own page says its certification or listing is optional, code no longer counts it as a hurdle and quotes that line. Sentences limited to some apps, such as private or test apps, do not count.

How it was checked: the new rule corrected the saved faulty guide using the live Todoist page. A full new run did not open that page, so it said that no public review step was found and that this is not confirmed. That is less useful, but not wrong.
