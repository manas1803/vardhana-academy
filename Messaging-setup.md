# Vardhana Academy • WhatsApp

## Free mode (default)

No provider setup is needed for manual WhatsApp messages. Sign in to WhatsApp on your computer or in your browser. Manual events never enter the automatic queue.

1. Open **Members → Add member** or **Enquiries → Convert**. Enter the member’s WhatsApp number. The app uses it by default. Record any required WhatsApp permission separately.
2. Complete the course, instructor, schedule and payment fields. Choose **Save enrollment & open WhatsApp Web** to prepare a draft or **Save member and enroll** to open the receipt only. A member-only save issues an MID and defers the QR card until enrollment.
3. Enrollment prepares a one-page receipt PDF and a two-page membership card PDF with the attendance QR, member ID, course, schedule and validity on page one and terms on page two. The greeting is **Welcome to Vardhana Academy**. Where supported, choose **Share both PDFs** and select WhatsApp and the correct member. Otherwise choose **Open WhatsApp Web** on Windows. Paste with Ctrl+V in the chat. Check the number, greeting and both files before pressing Send. Some clients require sending the greeting separately or using Attach → Document for the files.
4. Reopen a card using **Members → Smart card → View QR**.

**Save both PDFs** creates a new Vardhana documents folder in Downloads. You can also download individual files by selecting their names. Filenames include the member name and generation time in India. Examples include `Example Member 2839(19-12-2026_04-32-PM).pdf` and `Example Member _MemberCard_19-12-2026_04-32-PM.pdf`.

Opening a draft does not confirm delivery. Keep documents private and check the recipient. Company profile values override the sample academy logo, contact details and rules.

## Manual delivery

- After staff registration, choose **Open WhatsApp** on the staff card. Paste the copied QR image or download and attach it. Existing staff can use **Staff registration → Staff QR**.
- Saving a new enquiry opens an acknowledgement draft. Use **Enquiries → WhatsApp** to reopen it.
- In **Attendance**, choose **Low sessions** or **Completed** on the corresponding visit while that balance is current.
- Check the recipient and attachments before sending. Manual drafts require a person to press Send.

## Automatic WhatsApp delivery

The Windows app uses the Meta WhatsApp Cloud API. Sign in as admin and open **Academy settings → WhatsApp settings**. Select automatic mode. Enter the business phone number ID, access token, Graph API version, language code and four approved template names. The language and ordered parameters must match the approved templates. Use a dedicated token and keep it out of source control and chat. The app encrypts it for the current Windows account.

| Default template | Header | Body parameters in order | Trigger |
|---|---|---|---|
| academy_staff | Image of staff QR | Name, staff ID | First staff registration |
| academy_enquiry | None | Name | First enquiry save |
| academy_low | None | Name, MID, course, sessions left | First drop to four, or first visit on a shorter pack with sessions left |
| academy_finished | None | Name, MID, course | Last session used |

Example template bodies for approval

- **Staff** — Welcome to Vardhana Swimming Academy, {{1}}. Your staff ID is {{2}}. Scan the attached QR when you arrive.
- **Enquiry** — Hello {{1}}, thank you for enquiring about swimming classes at Vardhana Swimming Academy. Reply here with any questions.
- **Low sessions** — Hello {{1}}, your membership {{2}} for {{3}} at Vardhana Swimming Academy has {{4}} sessions left.
- **Completed** — Hello {{1}}, you have completed the sessions for membership {{2}}, course {{3}}, at Vardhana Swimming Academy.

Confirm permission to contact recipients before enabling. Test in an isolated workspace with a permitted number first. Saving automatic mode enables live delivery for all new qualifying records with valid Indian numbers. Provider charges may apply. Existing records are not messaged retroactively. Staff QR codes use the permanent numeric part of the ID even if the designation changes. Each member milestone is unique per receipt. Backdated attendance also counts. An alert that no longer matches the balance is skipped before dispatch. Deleting attendance cannot recall an already sent message.

Keep the app open with internet access. **WhatsApp settings** shows the latest 200 queue entries. Accepted means Meta acknowledged the request. Check provider delivery before retrying an unknown outcome. Returning to manual mode skips queued and retrying messages. Member enrollment PDF sharing stays manual in both modes.
