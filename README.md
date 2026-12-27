# Vardhana Academy Management System

[Free WhatsApp sharing and optional provider setup](Messaging-setup.md)

Cross-platform offline-first desktop application for Windows and Linux.

## Managing members

Administrators can use **Members** to manage an individual MID.

- **Deactivate** blocks check-ins, new enrollments and session alerts. History and balances remain available. Course dates continue to run.
- **Reactivate** restores access under the existing course dates and remaining sessions. Use the inactive filter to find the member.
- **Permanently delete** requires confirmation and the signed-in administrator's password. This removes linked local records including receipts, balances, attendance, converted enquiries and message logs. Other MIDs sharing the phone number are preserved. Existing backups, exported PDFs, original spreadsheets and delivered messages remain outside the deletion.

## Stack
- Tauri 2 + Rust
- React + TypeScript + Vite
- Bundled SQLite for desktop persistence. See [database setup and transfer](database/README.md).

## Prerequisites
Install Node.js LTS, Rust, and the platform-specific Tauri prerequisites: https://v2.tauri.app/start/prerequisites/

## Run
```bash
npm install
npm run tauri dev
```

## Build
```bash
npm run tauri build
```

On Windows, this creates a 64-bit NSIS setup installer at
`src-tauri/target/release/bundle/nsis/`. The installer includes the WebView2
offline runtime installer, so the target PC does not need Node.js, Rust, or an
internet connection to install WebView2. This installer targets Windows 10 or
11 on a 64-bit processor. Test it on the destination PC before distributing it
broadly.

To build the Windows installer, the development PC needs Node.js, Rust with the
MSVC toolchain, and Microsoft C++ Build Tools with **Desktop development with
C++** installed. Then run `npm install` and `npm run tauri build`.

## Current status
The desktop app opens the per-user SQLite workspace at startup. An empty installation initializes from its existing WebView records when present. The browser preview uses a separate IndexedDB workspace.

## V1.1 local trial

Create the first administrator on launch. Under Administration, complete Company profile, set the GST rate, add an active course with sessions, and register an instructor. Fees exclude GST. Discounts are rupee amounts. Daily sales includes editable sample services.

Use Enquiries → Convert → Save member and enroll. For families, enter the same number in Add member and select an enquiry. Receipts → View QR opens the combined printable receipt and card. Choose Open WhatsApp Web and paste both copied PDFs into the chat. If paste fails, attach the saved files from Downloads as documents. Attendance accepts a keyboard-style scanner or MID.

Desktop development and release builds share the same local SQLite file under the current Windows account. Close the app before copying the file. Roles restrict the UI only. Protect the unencrypted file and backups using Windows account permissions and encrypted storage.

## Edge smoke test

Build with npm run build, then run npm run preview -- --port 5188 --strictPort. In a second terminal run npm ci --prefix .qa and node .qa/test.cjs. The test uses a fresh Edge profile and suppresses printing.

## Admin tools

- Academy settings groups instructor days, instructor timings, ratings and GST settings. Rate changes apply to future enrollments.
- Sales → Sales report is available to admins. Academy overview shows today's collections and payments out, outstanding fees, month-to-date and calendar-year collections, and enrollment and enquiry counts. The year selector controls annual charts and Excel reports. Click a month to compare collections, expenses (including salary payments) and cash profit. Margin is cash profit divided by collections. The expense pie shows category shares for the selected period. Course counts use enrollment start dates. Collections use payment dates and the executive recorded with each payment. Older sales without attribution appear as Unassigned.
- Trends & forecast shows payments received over 30, 60 or 90 days. The 30-day estimate uses the daily average including zero-payment days. Use Print / Save PDF for a copy.
- Staff registration assigns a number starting at 100 with a designation suffix. Opening older desktop databases migrates numeric staff IDs and updates receipt and attendance links. Back up the closed database before upgrading.

## Entrance scanner

Set a 2D QR reader to USB HID keyboard mode with a single Enter suffix. In Attendance, choose **Scanner mode** and keep the app in the foreground. This mode accepts membership QR codes only. Use the regular Attendance screen for manual MIDs, backdated entries, camera scans or choosing between multiple eligible courses. Exit and sign out returns to login.

A successful scan displays the first name, expiry date and sessions left. Every valid scan consumes one session, including immediate repeats of the same QR on any signed-in tab. Delete accidental check-ins from Attendance history to restore sessions. The scanner does not capture input while another application is active.

## Workspace workflow

1. Use Overview to open due enquiries, renewals, outstanding balances and today's attendance. A renewal appears when the latest active membership ends within seven days and has sessions left.
2. In Enquiries, set the next follow-up date. Edit the record to append dated notes. Convert it directly or use Add member and choose a matching enquiry by phone.
3. Add member opens the combined enrollment form. Save member and enroll records the profile, enquiry conversion and receipt together. To defer enrollment, select Save member only and enroll later. When setup is incomplete, Save member is available by default. Use Members → Enroll to enroll an existing member.
4. Enrollment calculates the inclusive end date, GST and balance. For a partial payment, enter the agreed next payment date. Renewal defaults to the day after the existing end date if sessions remain.
5. In Attendance, use a camera, keyboard scanner, or MID. Select a date first to backfill. The first registration QR stays valid across edits and renewals. Each check-in uses one session, including repeat visits on the same day. An admin can delete an individual check-in to restore its session.
6. Instructor report shows current assignments and a separate attendance period. New visits keep their original instructor and slot after reassignment. Older visits without these fields use the receipt assignment available at upgrade or first edit.

The smoke test uses an isolated browser profile and a simulated camera fed the receipt QR image. It does not test physical devices or send WhatsApp messages.

## Staff visits, slot planning and Excel

Use **Staff registration → Staff QR** to share a staff card. The same USB scanner, camera and attendance form accept both member and staff cards. Staff visits appear under **Staff attendance** and do not consume member sessions. Administrators can delete mistaken visits.

**Slot overview** shows chronological cards colored by relative scheduled headcount for the selected date, with optional instructor filtering. Choose **View report** beside a slot to open the instructor report for that slot and date. Both views share the instructor filter. Attendance counts follow the slot recorded with each visit. Multiple check-ins by the same person in one slot count as one member present. Enrollment timing options show distinct assigned members with remaining sessions whose schedules overlap the selected days.

**Export Excel** downloads all matching rows across pages, excluding buttons and photos. The Windows app writes workbooks to Downloads. Treat these files as private academy records.

## Expenses and staff salaries

Admins can open **Sales → Expenses**. **All expenses** counts actual payments by payment date. Choose **Add expense** to enter a non-salary payment. The category and search filters affect the history and Excel export. Summary cards always cover the full month.

For payroll, choose **Staff salaries**, select the month, then choose **Pay by staff ID** or **Record payment** beside a staff member. Staff registration supplies the fixed monthly salary. Enter whole OT units and incentives for the entire month. The proposed payment equals fixed salary plus OT and incentive pay, less earlier installments. Enter a lower amount for a partial payment. Editing unit counts updates the breakdown for that staff member and month. Each installment retains its own payment amount.

Administrators can change **Academy settings → Salary rates**. Defaults are ₹100 per OT unit and ₹200 per incentive. The first payment for a person and month saves the fixed salary and unit rates used. Changing defaults does not reprice months with recorded payments. Older salary records are treated as fixed pay with zero extra units.

A March salary paid in April reduces March's salary balance and appears in April's spending. The ledger records payments only. It does not transfer funds or deduct expenses from the sales forecast. Edit or delete incorrect payments in the payment history.

## Administrator receipt actions

In Receipts, open the three-dot menu. Each action requires an administrator password and reason. Review or print the history in Cancelled receipts.

- **Cancel membership** stops access for that enrollment and clears its unpaid balance. Collections and previous visits remain. A full refund can still be recorded later.
- **Refund payment** closes access and records all installments actually returned, on the date of entry. Return the money separately before confirming. Partial and repeat refunds are blocked.
- **Void incorrect receipt** excludes the incorrect entry and its visits from totals. The original record remains available for audit. Enter a corrected receipt separately if needed.

Earlier cancellations retain their previous reporting treatment because their reasons are unknown.
