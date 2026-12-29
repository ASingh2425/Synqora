# Synqora Privacy Policy

Effective Date: December 29, 2026

Synqora ("we", "our") values your privacy. This Privacy Policy describes how we handle information in connection with the Synqora Chrome Extension.

### 1. Information Collection and Storage
*   **Authentication Data**: Synqora never sees your GitHub password. Your GitHub access token is kept in Chrome's `chrome.storage.sync`, which Chrome may sync between browsers signed in to your Google account. It is not stored on our servers.
*   **User Code**: The extension extracts your code submissions from LeetCode, CodeChef, and HackerRank when a submission is accepted. This code is pushed directly and securely via HTTPS to your chosen personal GitHub repository.
*   **No Third-Party Analytics**: We do not use trackers, analytics tools, or third-party cookies. We do not collect or monitor your browsing history.

### 2. Information Usage
All data accessed by Synqora is used solely for its core purpose: to synchronize your competitive programming solutions to your GitHub account.

### 3. Data Transfer and Security
Your code is sent over HTTPS from your browser directly to the official GitHub API (`https://api.github.com`). Signing in and disconnecting pass through our small server function (`https://dsa-extension.vercel.app`), because GitHub requires the app's secret for both. It exchanges the sign-in code for a token, or asks GitHub to revoke the token, and stores neither.

### 4. Removing Access
Press **Disconnect GitHub** in Synqora Settings to revoke Synqora's access to your GitHub account and delete the stored token. You can also revoke it at any time in GitHub under Settings > Applications > Authorized OAuth Apps.

### 5. Contact
For any questions regarding this privacy policy, please open an issue in the official repository:
`https://github.com/ASingh2425/Synqora`
