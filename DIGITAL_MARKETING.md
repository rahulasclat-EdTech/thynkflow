# Digital Marketing module

## Deploy
1. Deploy the backend. The four `dm_*` tables are created automatically on the first request; no migration command and no new packages.
2. Deploy web-admin. No new environment variables.

## Use
1. **Digital Marketing → Projects & Task List** (admin): add projects, then tasks with a Task Type (Creative Design, Blog Writing, Posting, SEO Activity, Website Activity, Report, Blog Posting, Blog Sharing) a Frequency and a Qty (how many per due date). Users enter the quantity done; a task can be marked completed only when it reaches the Qty, otherwise save it as In progress. Tasks created before Task Type existed show "Not set"; edit them to choose one. Tick several projects to create the same task in each; after that, each copy is edited and allocated separately.
2. **Allocation** (admin): tick tasks and users, choose the start date, press Allocate.
3. Mobile app: the **Digital** tab (it replaces the Products tab) shows each user their own tasks to update. Admins also get a **User wise** view. Setup, allocation and reports are on web.
   - Web: **Digital Marketing → User wise Tasks** (admin) lists allocations by user and project, broken up by frequency, with Excel export.
4. Users see their entries under **Activities → Digital Marketing** (or Digital Marketing → My Tasks). There they can filter by project and Task Type, see assigned / pending / overdue counts, and view the next 3 working days.
5. **Reports**: user / task / project / task type / day / week / month, completion, pending and repeat pending; Excel export.

## Rules
| Frequency | When it appears |
|---|---|
| Daily | Monday to Saturday |
| Weekly | Monday by default. Admin can change the day; the user can move one week's entry within that week |
| Twice / Thrice weekly | The 2 or 3 days picked on the task (adjustable per allocation), every week |
| Monthly | 1st of the month, or the 2nd if the 1st is a Sunday |
| As required | On the date the admin picks |

- Public holidays are not skipped; an admin can cancel an entry from Reports.
- If an allocation's weekly or monthly date has already passed, the first entry is in the next week or month.
- A comment is required to mark a task completed. Links are optional.
- Overdue = due date passed and not completed. Pending = due today or earlier and not completed.
- Repeat pending = the same user has 2 or more overdue entries of the same task.
- Entries are created when someone opens the module (no cron job); skipped days are filled in then.
- Admins see everyone; other users see only their own data.

## Files
New: `backend/src/routes/digital_marketing.js`, `backend/src/utils/dmSchedule.js`,
`web-admin/src/pages/DigitalMarketingPage.jsx`, `web-admin/src/pages/UserTasksPage.jsx`,
`web-admin/src/components/dm/`, `web-admin/src/utils/dmReports.js`

Edited: `backend/src/index.js`, `web-admin/src/App.jsx`, `web-admin/src/components/layout/Layout.jsx`, `web-admin/src/index.css`
