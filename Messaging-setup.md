# Vardhana Academy • WhatsApp and SMS

## Free mode (default)

No provider setup is needed for manual WhatsApp messages. Sign in to WhatsApp on your computer or in your browser. In **Administration → Messaging**, free mode keeps automatic WhatsApp and SMS off. Manual events never enter the automatic queue.

1. Open **Members → Add member** or **Enquiries → Convert**. Enter the member’s WhatsApp number. The app uses it by default. Record any required WhatsApp permission separately.
2. Complete the course, instructor, schedule and payment fields. Choose **Save enrollment & open WhatsApp Web** to prepare a draft or **Save member and enroll** to open the receipt only. A member-only save issues an MID and defers the QR card until enrollment.
3. Enrollment prepares a one-page receipt PDF and a two-page membership card PDF with the attendance QR, member ID, course, schedule and validity on page one and terms on page two. The greeting is **Welcome to Vardhana Academy**. Where supported, choose **Share both PDFs** and select WhatsApp and the correct member. Otherwise choose **Open WhatsApp Web** on Windows. Paste with Ctrl+V in the chat. Check the number, greeting and both files before pressing Send. Some clients require sending the greeting separately or using Attach ? Document for the files.
4. Reopen a card using **Members → Smart card → View QR**. Use **WhatsApp update** beside today’s attendance entry to share the remaining sessions and validity.

**Save both PDFs** creates a new Vardhana documents folder in Downloads. You can also download individual files by selecting their names. Filenames include the member name and generation time in India. Examples include `Example Member 2839(19-12-2026_04-32-PM).pdf` and `Example Member _MemberCard_19-12-2026_04-32-PM.pdf`.

Opening a draft does not confirm delivery. Keep documents private and check the recipient. Company profile values override the sample academy logo, contact details and rules. The optional paid template flow below still sends a QR image separately from manual PDF sharing.

## Optional paid automation on Windows

1. Open **Administration → Messaging** as an administrator and select **Automatic · paid providers**. An internet connection is needed to contact the providers. Keep the desktop application open, including at the sign-in screen, for the queue to run.
2. In WhatsApp Manager, submit the two templates below. Use positional variables, select the same language for both and supply an image example for both. In Vardhana enter your Meta business phone number ID, an access token with WhatsApp messaging permission, a supported Graph API version, the exact approved template names and their language code. The phone number ID is the numeric resource ID from Meta.
3. In MSG91, configure the sender and Indian DLT-approved SMS templates for attendance and reminders. Match the variable names and order below. Enter your MSG91 auth key and the two **MSG91 flow template IDs** in Vardhana. Never paste secrets into chat or source files.
4. Review member permissions and due reminders first. Enable the desired channels and save. New eligible events and due reminders may now incur charges. Switching back to free mode skips pending automatic messages. Messages already submitted cannot be recalled.
5. Test with a phone you control. Check the queue and both provider dashboards. Compare the received QR with the printed card by scanning it at Attendance. A second check-in on the same date is blocked.

Settings are encrypted using Windows DPAPI. After transferring your database to another Windows account, enter credentials again. Review pending messages before enabling. Run only one active copy of the academy database to avoid duplicate notifications. The existing app uses UI-level administrator controls. Limit access to the Windows account, application files and unencrypted SQLite records.

## WhatsApp templates

### academy_welcome • image header

Welcome to Vardhana Swimming Academy, {{1}}. Your member ID is {{2}}. Your course is {{3}}, from {{4}} to {{5}}, with {{6}} sessions at {{7}}. Please present the attached QR code at each visit.

### academy_renewal • image header

Hello {{1}}, your enrollment has been renewed. Member ID {{2}}. Course {{3}} runs from {{4}} to {{5}}, with {{6}} sessions at {{7}}. Use the new QR code for this enrollment.

The image is generated locally and uploaded to Meta for the specific receipt. The QR encodes VA-MID-RECEIPT. A member-only save has no enrollment to scan. A subsequent receipt for the same member and course uses the renewal template.

## MSG91 templates

Use the following example wording when registering the templates, adapting it to match your approved content. The app supplies only template IDs and variables.

**Attendance**

Vardhana Academy recorded attendance for MID ##VAR1##. Days until expiry: ##VAR2##. Valid through ##VAR3##. Remaining sessions: ##VAR4##.

**Reminder**

Vardhana Academy reminder for MID ##VAR1##. Days until expiry: ##VAR2##. Your course is valid through ##VAR3##.

Use VAR1, VAR2, VAR3 and VAR4 as the MSG91 recipient field names. Dates are YYYY-MM-DD. The end date is the last valid day and shows zero days until expiry. Attendance SMS is for same-day check-ins only. On a reminder date, both a reminder and an attendance SMS can be due.

## Delivery and privacy

- Enable SMS for each consenting member in Members. Changing the number clears SMS permission. WhatsApp enrollment sharing requires no checkbox.
- The queue checks every 20 seconds while the app is running. SMS reminders run from 9 am IST every day from the start date through the last valid day (zero days remaining). Each eligible enrollment can incur one reminder charge per day. No WhatsApp countdown or expiry message is sent. Later enrollments for the same course suppress earlier expiry reminders. Missed dates are not replayed.
- Connection failures and rate limits retry with increasing delays, up to 12 attempts. Obsolete events are skipped. A timeout after submission can produce an unknown status. Check your provider history before using Retry. Accepted is a provider acknowledgment. The local app does not receive delivery or read webhooks.
- Only future enrollments and check-ins create those messages. Historical attendance imports do not notify members. Manual WhatsApp text sharing is separate and still requires a person to send it.
- Provider references include [Meta image upload](https://www.postman.com/meta/whatsapp-business-platform/request/q3rsuse/upload-image), [Meta media templates](https://www.postman.com/meta/whatsapp-business-platform/request/2qbotrb/send-message-template-media), and [MSG91 SMS flow](https://docs.msg91.com/sms/send-sms).
