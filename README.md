# MFT

A Telegram Mini App for personal finance with an optional AI assistant. The interface is in English.

## Screens

Phones get a single column with a bottom bar. Screens 900 px and wider get a sidebar and
dashboard layouts. In Telegram on a computer, a header button switches to full screen.

- **First run:** asks for your full name.
- **Home:** a greeting with your name, total funds in the default currency, the money held in each currency, income, expense
  and savings actions, recent entries.
- **Analytics:** week, month and year spending, limit, category chart, daily chart.
- **Savings:** savings goals with manual and quick deposits.
- **Assistant:** score and AI chat, with saved chat sessions.
- **Profile button:** currencies, opening balances, limit, name, light or dark theme, AI setup, backup, access check.

## Currencies

The app supports AZN, USD, TRY, EUR and GBP. AZN is the initial default. Settings hold one default
currency and any of the others as additional ones. Entries and custom savings amounts let you pick
among them.

- An entry keeps its own currency and amount. It also saves its value in the default currency of
  that moment, which history, limits and charts use.
- Total funds convert what you hold in each currency at the latest rate.
- Each savings goal has one currency. Amounts added in another are converted when you add them.
- Changing the default currency rewrites no stored amounts. Older values may then be converted at
  the latest rate.
- Saving in the default currency works without rates. Converting needs them.
- Currency exchange between your wallets is not a separate operation yet.

The app has no bank connection. Entries are typed in, and savings are records only: no money
moves. The score is a simple calculation in [lib/stats.js](lib/stats.js).

## How it works

- **Data:** Telegram CloudStorage, one separate ledger per Telegram account. There is no database.
- **Chats:** saved in the same CloudStorage, up to 20 chats of limited length. Backups do not
  include them.
- **App and API:** Next.js on Vercel.
- **AI:** the Google Gemini API, using each user's own Google AI Studio key, entered in Settings.
- **Bot:** private. Only allowed users get the Open button and replies.

## Vercel variables

| Name | Value |
|---|---|
| `BOT_TOKEN` | Token from @BotFather |
| `ALLOWED_IDS` | Numeric Telegram user IDs, separated by commas |
| `TELEGRAM_WEBHOOK_SECRET` | Output of `openssl rand -hex 32` |
| `APP_URL` | Production URL, starting with `https://` |

Redeploy after changing them.

## Set up the bot

After deploying, put `BOT_TOKEN`, `ALLOWED_IDS`, `TELEGRAM_WEBHOOK_SECRET` and `APP_URL` (the
production URL) in `.env.local`. Each allowed user should message the bot once. Then run:

```bash
node --env-file=.env.local scripts/set-webhook.mjs
```

This registers the webhook and puts the **Open** menu button only in the chats of users in
`ALLOWED_IDS`. It also removes the bot's command list, so others should see no menu button, and
the bot never replies to them. It reads each setting back and
reports the result. It discards bot messages that are still waiting. While a webhook is set,
`getUpdates` does not work. When an allowed user sends `/start`, the bot sets their Open button
again (using `BOT_TOKEN` and `APP_URL` in Vercel), so a newly added user only has to send
`/start` after you redeploy. To take the button from
someone you removed, add `--remove=<their id>`.

Keep the **Main Mini App** disabled in @BotFather. It adds Open buttons on the bot's profile and
in lists that Telegram cannot limit to certain users.

## Development

```bash
npm install
npm run dev
npm test
```

Outside Telegram, development mode keeps entries in `localStorage`. Production builds only run
inside Telegram. Use test data only in development.

## Security

- `/api/session`, `/api/ai/models`, `/api/ai/test` and `/api/chat` require signed Telegram `initData`, less than
  one hour old, from a user in `ALLOWED_IDS`. Missing or malformed settings refuse every request.
- The webhook requires Telegram's secret header and ignores everyone not in `ALLOWED_IDS`.
- The AI receives chat messages (limited in number and length), plus balance, limit, savings
  totals and monthly sums by category. Entry titles and goal names are not added. Anything typed
  into the chat is sent. The server writes the system prompt and only contacts `https://generativelanguage.googleapis.com`.
- The Gemini key and model are saved in Telegram CloudStorage, so all devices on the same
  Telegram account share them. The key therefore leaves the device: anyone with access to the
  Telegram account, or to what the app can read, can get it, and CloudStorage is not known to be
  end-to-end encrypted. Use a key made only for this app. It passes through the server on AI
  requests, and the app code does not store or log it there. Backups do not include it.
- A Content Security Policy limits which scripts run and where the page can connect.
- Exchange rates come straight from [ExchangeRate-API](https://www.exchangerate-api.com) to the
  browser. It receives a currency code and, like any website, the device's IP address.

### Limits

- The page is public. It contains no user data. Inside Telegram, the app shows its screens only
  after the server confirms an allowed account. That check runs in the browser, so someone could
  bypass it, but they would reach only their own empty storage; protected routes still refuse them.
- On Gemini's unpaid tier, Google may use what is sent to improve its products, and human
  reviewers may read it. Google's [terms](https://ai.google.dev/gemini-api/terms) say not to send
  personal or sensitive information there, require users to be 18 or older, and require the paid
  service for apps offered to users in the EEA, Switzerland or the UK.
- Rate limits are per server instance, so they are not a spending cap.
- The app does not encrypt ledger data. Do not assume CloudStorage is end-to-end encrypted.
- The app trusts Telegram's script, Telegram, Vercel, Google and its npm packages.
- Backups are unencrypted text. Keep them private.

## Credits

- Rates By [Exchange Rate API](https://www.exchangerate-api.com)
- Icons: Material Symbols by Google, Apache License 2.0
- Font: Inter

## License

MIT
