# Call duration report

## Deploy (in this order)
1. Backend. The `call_timings` table is created automatically.
2. Web admin.
3. Mobile app: build a new APK (`npm run build:android`) and install it on each phone. No new packages or permissions.

## Where to see it
- Web: Reports → Call Duration (cards, agent wise, day wise, call details, Excel).
- App: Reports → Call Duration (summary and call list).

Slabs: under 1 min; 1 to under 3; 3 to under 5; 5 min and more. Admins see all agents, others only their own.

## How duration is measured
It is the time the app is in the background after Call is tapped. It is an estimate:
- includes dialling and ringing, so an unanswered call still has a duration;
- ends early if the user switches back to ThynkFlow during the call;
- runs long if the user does something else after hanging up before returning;
- shows "Not captured" if the dialer never opened, the gap exceeded 2 hours, or the phone closed the app during the call and it was not reopened within 30 minutes;
- is kept on the phone and retried until the server accepts it (up to 7 days, latest 10 calls).

Calls made from the web, or dialled directly from the phone, are not recorded. Data starts from installation of the new app.
