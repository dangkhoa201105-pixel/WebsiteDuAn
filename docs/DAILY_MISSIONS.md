# BookNest Daily Missions

Base repository: dangkhoa201105-pixel/WebsiteDuAn, main at 52c0a98018a3345855b3fa3337747d7e647585fc.

## Behavior

Both /account/lucky-spin (the actual wheel) and /account/coins (the existing coin wallet) expose the same server-backed daily mission board. The wheel retains the existing odds and grants one free spin per Vietnam calendar day. Claimed rewards are saved as bonus spins, carried forward indefinitely, and spent only after the daily free spin.

| Mission | Reward | Server rule |
| --- | --- | --- |
| LOGIN | 1 | Valid authenticated session |
| BROWSE | 1 | 300 accumulated seconds of recent foreground interaction heartbeats |
| CART | 1 | A successful server cart save adds a valid purchase or rental product |
| PAYMENT | 2 | Genuine paid, non-cancelled purchase order with items and positive amount; SePay additionally requires a matching live APPLIED transaction |
| SHARE | 1 | Authenticated explicit share action (Facebook, Instagram, Zalo or copy) |

Mission status is keyed by the server's Asia/Ho_Chi_Minh calendar day; there is no reset cron. Unclaimed rewards expire at midnight; claimed bonus turns do not. Coin and voucher history is unchanged. Cash counts only when delivered and paid; simulated or sandbox payment does not count. Real PayOS remains eligible through its verified PAID status.

## Implementation

- `DailyMissionProgress`: user/day primary key, cumulative seconds, heartbeat timestamp, completion flags and claimed IDs.
- `SpinTurnWallet`: per-user nonnegative count; payment/coin wallets are unchanged.
- `LuckySpinPlay`: nullable freeSpinDate and requestId with per-user unique indexes. The migration marks all existing spin rows as the free play for their date before removing the old one-play-per-day constraint.
- `GET /api/account/daily-missions`: mission status and reward balance.
- `POST /api/account/daily-missions`: validates session and action; accepts only heartbeat/start, share/platform, claim/mission. No user ID, reward amount, elapsed time or payment/cart completion is accepted from clients.
- Claim uses an atomic conditional update plus wallet credit in one transaction. Spin uses a per-user PostgreSQL row lock and one transaction for turn usage, result and coin/voucher issuance. Retrying the same requestId returns the prior result.
- The existing signed SePay webhook code is unchanged; paid order and APPLIED transaction are read directly, avoiding a second webhook or double-reward branch.
- Global activity tracker pauses in background/unfocused tabs and after 60 seconds idle; server measures intervals and uses compare-and-swap to avoid parallel tab duplication. This limits abuse but cannot prove real human interaction against a scripted client.
- Share only records the explicit interaction, not proof of external publication or delivery. Instagram/Zalo open their sites and attempt to copy the link.
- Local carts retain guest behavior; explicit additions attempt the existing merge API and mission completion only occurs after the backend confirms a qualifying addition. If synchronization fails, users can open their cart to retry.

## Local verification (never point at production)

1. Create a disposable local PostgreSQL database named `booknest_test_daily` (or use the existing isolated test runner).
2. Set DATABASE_URL and TEST_DATABASE_URL to that same isolated DB. Use a test-only JWT_SECRET. Do not copy production SePay or Neon credentials.
3. Run `npm ci`, `npx prisma generate`, `npx prisma validate`, `npx prisma migrate deploy`, `npx next typegen`, `npx tsc --noEmit`.
4. Run `node --import tsx --test tests/daily-missions.test.ts tests/daily-missions.integration.test.ts tests/lucky-spin.test.ts`. The integration test uses a fake signed SePay webhook only against the disposable local DB; no real payment or network call is made.
5. Run the entire suite via `npm test`, or if the environment forbids tsx's Unix socket, use `node --import tsx --test tests/*.test.ts`. The catalog seed test internally launches tsx and will still fail under socket restrictions.
6. Run `npx next build` separately from migration. The existing `npm run build` includes `prisma migrate deploy` and MUST NOT be used with production credentials for this review.

The original main branch was also tested separately: the legacy catalog seed test failed due to Unix socket restrictions, and PayOS sandbox/shipping fee and SePay shipping quote assertions failed both before and after this change. They are outside this feature's scope.

## Deployment gate

Do not push any branch to a GitHub repository connected to Vercel until the owner confirms; preview deploys may run automatically. Before deployment: review the patch, verify actual Vercel repository/commit and credentials, back up Neon, test an isolated staging DB and preview with sandbox settings, and resolve/review legacy failures. The schema and code must activate together. Do not simply revert the old unique constraint after multiple spins have been made; it cannot represent additional historical plays. Use a reviewed forward fix/rollback plan preserving rewards and financial history.
