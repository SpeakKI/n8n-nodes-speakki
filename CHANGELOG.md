# Changelog

## 0.1.1

- The nodes and the credential are now named SpeakKI, SpeakKI Trigger and SpeakKI API. Existing workflows and credentials keep working; nodes already on the canvas keep their old label until you rename them.
- API requests time out after 30 seconds.
- Dates without an offset are read in the workflow time zone.
- Error details are kept when "Continue On Fail" is on.
- Corrected the hint on call actions: the approval is remembered for the webhook URL and survives a re-registration.

## 0.1.0

- SpeakKI Trigger with automatic webhook registration, Standard Webhooks signature check and responses to `call.starting`.
- SpeakKI node: start, get and list outbound calls; get and list conversations, contacts and appointments; list assistants; download WhatsApp media.
- SpeakKI API credential with connection test.
