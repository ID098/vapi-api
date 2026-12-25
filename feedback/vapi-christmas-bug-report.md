# vAPI Christmas feedback — Paid Call checkout: maximum-price default blocks a valid payment

## Summary
When paying for a $2.50 USDC video Call (FLUX 3 Max) from my connected wallet in the vAPI web console, payment failed repeatedly with a generic "Something failed on chain" error. The root cause was not my balance — the **Maximum price** field still held a default value of **0.10**, far below the $2.50 quote, and nothing on screen told me that was the blocker. I only found it by inspecting the form field by field.

## Environment
- Surface: vAPI web console (Call), mobile browser (Mises)
- Wallet: connected account wallet, USDC on Base, balance 6.15 USDC shown in the console
- Listing: vAPI video — FLUX 3 Max, $2.50 USDC per call on Base
- Date: 15 December 2026 (evening, Asia/Jakarta)

## Steps to reproduce
1. Open the FLUX 3 Max listing in Call and start a paid call.
2. Leave the Maximum price field at its default (0.10) — or simply do not notice it, since the quote on screen is $2.50.
3. Confirm/sign the payment.
4. Repeat after correcting the amount format: first with a comma decimal ("2,50", common in my locale), then "2.50", then "3.00".

## Expected result
- The Maximum price field should default to at least the quoted price (or be pre-filled with the quote), so a user with sufficient balance can pay in one attempt.
- If maximum price is below the quote, the form should block signing with a clear inline message such as "Maximum price (0.10) is below the quoted price (2.50)".
- The active wallet network (Base) should be visible next to the balance, so users can verify they are paying on the right network before signing.

## Actual result
- Every attempt failed with a generic on-chain error that did not name the cause.
- Nothing was charged and my balance stayed intact (verified after each attempt), but I could not tell whether the problem was the amount format, the maximum-price cap, or my wallet network — the network was not shown on the payment screen.
- After four failed attempts I gave up for the night rather than keep signing transactions I could not diagnose.

## Suggested improvement (one change)
Pre-fill Maximum price with the quoted price, validate it inline before enabling the sign button, and show the wallet network beside the balance. Any one of these would have turned four failed signings into one successful payment. A specific error message ("maximum price below quote") would also help users self-diagnose instead of abandoning the call.

## Notes
- No keys, account details, or private information are included in this report.
- Failed attempts are included as the task allows; no payment was completed for this listing.
