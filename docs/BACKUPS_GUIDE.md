# Backups: setting up, keeping the password, putting one back

Version 1.102.0. In the system: **System › Backups** (Admin and Directors).

A backup is one locked ZIP file with everything of the company: all ledgers and records, every document, the settings, and a folder for each member. The system makes it by itself on the 1st of each month at 02:00 (Kampala time), sends it to the places you chose, reads each copy back, and keeps the last 12 in each place.

## 1. The order to do it in

1. Admin: **Backups › Password › Set it.** Write the password on paper before you save it.
2. Admin: choose a **Director** as the second person who keeps it. Tell the password in person, never by email or in a chat. The Director types it once.
3. Admin: **Backups › Where they go**: connect at least one place (section 2). A small test file is sent, read back and removed.
4. A Director approves the place: it appears in the Director's **To do**. Nothing of the company is sent before that.
5. Admin: **Backups › Back up now**. Look whether every place says *Arrived*.
6. Both keepers: **Password › List of passwords (Excel) › Download the newest list**. Keep it outside the system and **not beside the backups**: whoever has both can read everything.

**Which place first?** Email is the quickest: it needs no app. But above about 18 MB an email carries all records without the uploaded files. Google Drive is the best second place, and its app also serves the calendar. Best are two different places.

## 2. Preparing a place

Google, Microsoft, Dropbox and pCloud each want to know the system before it may send files there. This is done once for each company. Each gives you an **ID** and a **secret**.

- Enter them only in **Render › the backend of that company › Environment**. Never into a chat, an email or a document.
- The address to enter ("redirect URI") is shown in the system: **Where they go › Connect**, step 1. It looks like `https://YOUR-BACKEND.onrender.com/api/backups/connected/google`. It must be exactly the same, letter for letter.
- After saving in Render, the backend starts again. Then click **Connect** in the system and sign in with the **account of the company**, not your own.

These websites change their pages from time to time, so a button may have another name than here.

### Google Drive

If Google Calendar is already connected, use the same app:

1. Open `console.cloud.google.com` and choose the project made for the calendar.
2. **APIs & Services › Library:** search *Google Drive API*, click **Enable**.
3. **APIs & Services › Credentials:** click the existing OAuth client. Under **Authorized redirect URIs** click **Add URI**, paste the address shown in the system, **Save**. Leave the calendar's address there.
4. **OAuth consent screen (Audience):** the publishing status must be **In production**. While it says *Testing*, Google ends the permission after 7 days and the backups stop. Click **Publish app**. The permission used here (only files this system made) needs no examination by Google; a note "Google hasn't verified this app" may still appear: *Advanced › Go to …*.
5. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are already in Render, nothing to add.

No calendar yet? Follow "Google Calendar", steps 1 to 5, in `DEPLOYMENT_GUIDE.md` first. It prepares both at once. You can then connect Google Drive without connecting the calendar.

### OneDrive

Microsoft lets you register an app only inside a "directory". A company with Microsoft 365 has one. With an ordinary Outlook account you must first open a free Azure account (it asks for a bank card). If that is too much, choose another place.

1. Open `entra.microsoft.com` › **App registrations › New registration**.
2. Name: `Company backups`. Supported accounts: **Accounts in any organizational directory and personal Microsoft accounts**.
3. Redirect URI: type **Web**, paste the address shown in the system. **Register**.
4. Copy the **Application (client) ID**: this is `MICROSOFT_CLIENT_ID`.
5. **Certificates & secrets › New client secret**. Copy the **Value** (not the Secret ID): this is `MICROSOFT_CLIENT_SECRET`. It is shown only once. **It runs out after 24 months at the latest**: put the day under Statistics › Legal deadlines, so that you are reminded.
6. **API permissions:** *Microsoft Graph › Delegated*: `User.Read`, `Files.ReadWrite`, `offline_access`.

Microsoft gives this permission for the whole OneDrive. Use an account that belongs only to the company.

### Dropbox

1. Open `www.dropbox.com/developers/apps` › **Create app**.
2. **Scoped access**, then **App folder**. Then the system sees only its own folder. Give it a name.
3. **Permissions:** tick `account_info.read`, `files.content.write`, `files.content.read`. Click **Submit**. Do this before connecting.
4. **Settings:** under **Redirect URIs** paste the address shown in the system, **Add**.
5. *App key* is `DROPBOX_CLIENT_ID`, *App secret* is `DROPBOX_CLIENT_SECRET`.

### pCloud

1. Open `docs.pcloud.com/my_apps`, sign in, create a new app.
2. Add the redirect address shown in the system. If you may choose, give it access to one folder and allow writing.
3. *Client ID* is `PCLOUD_CLIENT_ID`, *Client secret* is `PCLOUD_CLIENT_SECRET`.

If pCloud does not let you make a new app, write to their support or choose another place.

### Email

Nothing to prepare. Enter up to five addresses that only the company can read. A test email is sent.

## 3. The password

- At least 16 characters. Four or five unusual words are easy to remember.
- **If it is lost, nobody can open the backups made with it**, not even the maker of the system. As long as the system works, the list of passwords helps.
- Every 2 months the keepers are asked to type it. After five wrong tries they wait an hour.
- When it is changed, the older backups still need the old one. The number of the password is in the file `READ ME FIRST` of each backup, and in the Excel list.
- The list is made again with every backup. Only the keepers open it, with their own sign-in password, and the other keepers are told. The downloaded file is an ordinary Excel file without a lock.
- Do not change `JWT_SECRET` of the backend without need. The system then can no longer read the stored password and connections: set the password again and connect the places again. Backups already made are not affected.

## 4. Opening a backup to read it

1. Install the free program **7-Zip** (`7-zip.org`). Windows cannot open the file by itself.
2. Open the file with 7-Zip, type the backup password.
3. The ZIP file inside has no password. Folders 2, 3 and 4 are Excel files, folder 5 holds the documents. Documents that the system made are web pages: open them in any browser and print them from there.

## 5. The yearly test, on your computer

It shows that a backup really works. It sends no email at all, does no nightly work, and touches nothing of the running system. Use the **same version** of the system as the backup (the version is written in System › Backups › the backup, and in its contents list).

1. **A new, empty database.** In pgAdmin: right-click **Databases › Create**, name it `cms_backup_test`. Then in a terminal in the folder `cms`:
   ```
   psql -U postgres -d cms_backup_test -f schema.sql
   ```
2. **A new, empty folder for the files**, for example `C:\cms_backup_test_files`.
3. **Settings only for this terminal window**, in PowerShell in the folder `cms`. Your `.env` stays as it is:
   ```
   $env:DB_NAME = "cms_backup_test"
   $env:UPLOAD_DIR = "C:\cms_backup_test_files"
   $env:S3_BUCKET = "none"
   $env:PUT_BACK_KEY = "a key of at least 16 characters"
   node server.js
   ```
   `none` means: keep the files in the folder above, so that the test never touches the real file store. If the database user in `.env` is not `postgres`, let that user own the new database (Create › Owner).
4. Start the frontend as usual (`npm start` in `cms-frontend`) and open `http://localhost:3000/put-back`.
5. Type the key, choose **The yearly test**, the backup file and the backup password, **Put it back**.
6. The page compares every figure of the backup with the figures put back. All must say *Agrees*. **Print this report** and keep it.
7. Set a password for an Admin on the same page, sign in and look around. Every page says that it is a test copy.
8. Close the terminal window: its settings are gone. Delete the database and the folder.
9. In the real system: **Backups › Put a backup back › Note a test**.

## 6. Real use: the system is lost

1. Set up a new system as in `DEPLOYMENT_GUIDE.md`, in the version of the backup, with a **new, empty** database and a **new, empty** bucket.
2. In Render, backend › Environment, add `PUT_BACK_KEY`: at least 16 characters, your own choice.
3. Open `https://YOUR-FRONTEND/put-back`, type the key, choose **Real use**, the file and the password.
4. When all figures agree, set a password for the Admin, sign in and look around. Until the next step the system sends no email.
5. **Send the emails:** everyone gets a link to set a new password, valid for 7 days. Roles stay as they were.
6. Under **Backups**, set the backup password and connect the places again. Connect Google Calendar again under Settings.
7. **Delete `PUT_BACK_KEY` in Render.**
8. Then update to the newest version as usual.

What was recorded after the day of the backup is not in it and must be entered again. That is why more often than monthly may be better in busy times: **Backups › How often**.

If only an email copy "records only" is left: it brings back all records, figures and documents the system made itself. Uploaded files must be uploaded again.

## 7. When something goes wrong

| Message | What to do |
|---|---|
| … is full | Make room or keep fewer (How often). The system tries again after 1, 3 and 7 hours. Afterwards: open the backup, **Send again**. |
| … no longer accepts the connection | Connect it again with the same account. The approval stays. |
| The copy was damaged on the way | The system removed it and tries again. |
| The backup password can no longer be read | `JWT_SECRET` was changed. Set the password again. |
| This system does not have the same tables as the backup | Set up the version named in the message, put the backup back, then update. |
| … kept without the layout | The page of the system did not answer while the backup was made. All content is there. Nothing to do. |

Render's own backups of the database are extra. They stay useful for undoing a mistake of the last days.
