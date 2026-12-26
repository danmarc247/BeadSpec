<!-- Made from src/lib/trackers/guide/. Change it there, then run: bunx vitest run src/lib/trackers -u -->

# Connect an Issue Tracker

Steps for Linear, Jira, GitHub and GitLab, in the cloud and on your own server. The same guide is in BeadSpec+ under **Settings → Task source → Open the guide**. What the view shows is described in [Issue Trackers](./issue-trackers.md).

The menus, permissions and limits were checked in the documentation of each service on 2026-12-23.

## Linear

Linear runs only at linear.app. There is no version for own servers.

### What you need

- A Linear account that can see the team.
- A personal API key. An administrator can disallow keys of members under **Settings** > **Administration** > **API**.

### Create the token

1. In Linear, open **Settings** > **Account** > **Security & Access**.
2. Create a new personal API key and give it a name.
3. Limit the permissions to **Read**, and the access to the team that you connect.
4. Create the key and copy it.

Page: <https://linear.app/settings/account/security>

- **Rights:** Permission **Read**, for one team.
- **Expiry:** The documentation of Linear names no expiry date. Delete the key on the same page when you no longer need it.

### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Team key | `HAR` | The first part of an issue name: HAR in HAR-42. Linear calls it **Identifier**, in the settings of the team under **General**. |

The environment variable for the token is `LINEAR_API_KEY`. See [Keep the token](#keep-the-token).

### Copy issues with bd

To copy from Linear, the permission **Read** is enough. To copy to Linear, the key also needs **Write**.

`bd` reads the token from `LINEAR_API_KEY`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs LINEAR_API_KEY && export LINEAR_API_KEY
```

Lists your teams with their IDs. `bd` needs the ID, where BeadSpec+ needs the key. Only reads.

```bash
bd linear teams
```

Sets the team. Replace the zeros with the ID from the list. **Changes data:** Saves the setting for this project.

```bash
bd config set linear.team_id "00000000-0000-0000-0000-000000000000"
```

Assigns the states of Linear to those of Beads. Without these settings, `bd` copies nothing. **Changes data:** Saves the setting for this project.

```bash
bd config set linear.state_map.backlog "open"
```

Issues that are planned. **Changes data:** Saves the setting for this project.

```bash
bd config set linear.state_map.unstarted "open"
```

Issues that someone works on. **Changes data:** Saves the setting for this project.

```bash
bd config set linear.state_map.started "in_progress"
```

Finished issues. **Changes data:** Saves the setting for this project.

```bash
bd config set linear.state_map.completed "closed"
```

Canceled issues. **Changes data:** Saves the setting for this project.

```bash
bd config set linear.state_map.canceled "closed"
```

Lists what would be copied from Linear to Beads. Only reads.

```bash
bd linear sync --pull --dry-run
```

Copies from Linear to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd linear sync --pull
```

Lists what would be copied for one bead. Only reads.

```bash
bd linear sync --push --issues <bead> --dry-run
```

Copies one bead to Linear. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in Linear, where others see them.

```bash
bd linear sync --push --issues <bead>
```

- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.

### Problems with Linear

| Message | Status | Cause and fix |
|---|---|---|
| Linear does not accept the token | 401 | The key is incomplete or was deleted. Create a new one. |
| Linear does not find this project |  | The team key is wrong. Enter only the letters before the hyphen.<br>The key is limited to other teams, or your account does not see this private team. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| Linear sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| Linear allows no more requests for now | 429 | Linear allows 2,500 requests per hour and user. BeadSpec+ needs one request per 100 issues. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if Linear names a time. |
| The answer does not look like Linear |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [Linear: API and webhooks](https://linear.app/docs/api-and-webhooks), [Linear: Rate limiting](https://linear.app/developers/rate-limiting), [Linear: Teams](https://linear.app/docs/teams)

## Jira

### Jira Cloud

The address ends with atlassian.net.

#### What you need

- An account with the permission **Browse Projects** in the project. Issues with a security level that excludes you are missing.
- An API token of your Atlassian account, and the email address of that account.

#### Create the token

1. Open the page **API tokens** of your Atlassian account.
2. Select **Create API token**. Do not select **Create API token with scopes**: such tokens use another address and do not work in BeadSpec+.
3. Enter a name and an expiration date.
4. Select **Create** and copy the token.

Page: <https://id.atlassian.com/manage-profile/security/api-tokens>

- **Rights:** A token without scopes can do everything that your account can do in Jira, including changes. Atlassian has no read-only variant of it. For a strict limit, use an account that may only read the project.
- **Expiry:** After 1 to 365 days. The default is one year.

#### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Address | `https://harbor.atlassian.net` | The address of your Jira in the browser. BeadSpec+ removes the part after the host name. |
| Project key | `HRB` | The first part of an issue name: HRB in HRB-101. The key is also in the address of the project. |
| Email address of your account | `maya@harbor.example` | The address that you sign in to Atlassian with. The token must belong to this account. |

The environment variable for the token is `JIRA_API_TOKEN`. See [Keep the token](#keep-the-token).

#### Copy issues with bd

The same token copies in both directions. To copy to Jira, your account must be allowed to create and edit issues in the project.

`bd` reads the token from `JIRA_API_TOKEN`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs JIRA_API_TOKEN && export JIRA_API_TOKEN
```

These variables are also necessary. `bd` sends the token to an address only if a variable confirms it. On macOS and Linux, use `export NAME="value"` in the same terminal. On Windows, add them to the variables of your account.

- `JIRA_URL`: `https://harbor.atlassian.net`
- `JIRA_USERNAME`: `maya@harbor.example`

Sets the address. **Changes data:** Saves the setting for this project.

```bash
bd config set jira.url "https://harbor.atlassian.net"
```

Sets the project. **Changes data:** Saves the setting for this project.

```bash
bd config set jira.project "HRB"
```

Lists what would be copied from Jira to Beads. Only reads.

```bash
bd jira sync --pull --dry-run
```

Copies from Jira to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd jira sync --pull
```

Lists what would be copied for one bead. Only reads.

```bash
bd jira sync --push --issues <bead> --dry-run
```

Copies one bead to Jira. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in Jira, where others see them.

```bash
bd jira sync --push --issues <bead>
```

- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.
- Copying from Jira removes the assignee of a linked bead. A closed bead without an issue is created in Jira as "To Do", and the next copy from Jira opens the bead again.
- A refused copy to the tracker ends without an error code. Read the warnings in the output.

#### Problems with Jira Cloud

| Message | Status | Cause and fix |
|---|---|---|
| Jira does not accept the token | 401 | The email address belongs to another account than the token.<br>The token was created with scopes. Create one with **Create API token**.<br>The token has expired. Create a new one. |
| The token may not read the issues | 403 | Your account may not use this Jira. Ask an administrator. |
| Jira does not find this project | 400 or 404 | The project key is wrong, or your account may not see the project. Open an issue of the project in the browser to check both. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| Jira sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| Jira allows no more requests for now | 429 | Atlassian limits the requests of an account. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if Jira names a time. |
| The answer does not look like Jira |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [Atlassian: Manage API tokens](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/), [Jira Cloud: Rate limiting](https://developer.atlassian.com/cloud/jira/platform/rate-limiting/)

### Jira Data Center

Your company runs Jira on its own address.

#### What you need

- An account with the permission **Browse Projects** in the project. Issues with a security level that excludes you are missing.
- Jira 8.14 or later. Personal access tokens do not exist in earlier versions.
- A connection to the server, often through the VPN of the company.

#### Create the token

1. Open your avatar > **Profile**.
2. Select **Personal access tokens** in the menu on the left.
3. Select **Create token**, enter a name and, if you want, an expiry date.
4. Select **Create** and copy the token. Jira shows it only once.

The page on your server: `https://jira.company.example/secure/ViewProfile.jspa`

- **Rights:** The token can do everything that your account can do in Jira, including changes. For a strict limit, use an account that may only read the project.
- **Expiry:** You choose the date. An administrator can set a maximum, which is 365 days by default.

#### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Address | `https://jira.company.example` | The address of your Jira in the browser, up to the part before `/browse`, `/projects` or `/secure`. If Jira is in a folder, include it: `https://company.example/jira`. |
| Project key | `HRB` | The first part of an issue name: HRB in HRB-101. The key is also in the address of the project. |

The environment variable for the token is `JIRA_API_TOKEN`. See [Keep the token](#keep-the-token).

#### Copy issues with bd

The same token copies in both directions. To copy to Jira, your account must be allowed to create and edit issues in the project.

`bd` reads the token from `JIRA_API_TOKEN`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs JIRA_API_TOKEN && export JIRA_API_TOKEN
```

These variables are also necessary. `bd` sends the token to an address only if a variable confirms it. On macOS and Linux, use `export NAME="value"` in the same terminal. On Windows, add them to the variables of your account.

- `JIRA_URL`: `https://jira.company.example`

Sets the address. **Changes data:** Saves the setting for this project.

```bash
bd config set jira.url "https://jira.company.example"
```

Sets the project. **Changes data:** Saves the setting for this project.

```bash
bd config set jira.project "HRB"
```

Selects the version of the API that Data Center has. Without it, every copy fails with status 404. **Changes data:** Saves the setting for this project.

```bash
bd config set jira.api_version "2"
```

Lists what would be copied from Jira to Beads. Only reads.

```bash
bd jira sync --pull --dry-run
```

Copies from Jira to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd jira sync --pull
```

Lists what would be copied for one bead. Only reads.

```bash
bd jira sync --push --issues <bead> --dry-run
```

Copies one bead to Jira. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in Jira, where others see them.

```bash
bd jira sync --push --issues <bead>
```

- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.
- Copying from Jira removes the assignee of a linked bead. A closed bead without an issue is created in Jira as "To Do", and the next copy from Jira opens the bead again.
- A refused copy to the tracker ends without an error code. Read the warnings in the output.

#### Problems with Jira Data Center

| Message | Status | Cause and fix |
|---|---|---|
| Jira does not accept the token | 401 | The token has expired or was revoked. Create a new one.<br>The token is an API token of Jira Cloud. Data Center needs a personal access token. |
| The token may not read the issues | 403 | Your account may not use this Jira. Ask an administrator. |
| Jira does not find this project | 400 or 404 | The project key is wrong, or your account may not see the project. Open an issue of the project in the browser to check both.<br>Jira is in a folder of the server, and the folder is missing in the address. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| Jira sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| Jira allows no more requests for now | 429 | An administrator of the server sets the limit. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if Jira names a time. |
| The answer does not look like Jira |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [Atlassian: Personal access tokens in Data Center](https://confluence.atlassian.com/enterprise/using-personal-access-tokens-1026032365.html)

## GitHub

### GitHub.com

The address starts with github.com.

#### What you need

- An account that can read the issues of the repository.
- A fine-grained personal access token for the owner of the repository. If the organization requires approval, an owner of the organization has to approve the token first.

#### Create the token

1. Open your profile picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens**.
2. Select **Generate new token**. Enter a name and an expiration date.
3. Under **Resource owner**, select the user or organization that owns the repository.
4. Under **Repository access**, select **Only select repositories** and choose the repository.
5. Under **Permissions**, add the repository permission **Issues** with **Read-only**. GitHub adds **Metadata** automatically.
6. Select **Generate token** and copy it.

Page: <https://github.com/settings/personal-access-tokens/new?name=BeadSpec&issues=read>

- **Rights:** Repository permission **Issues: Read-only**, for this repository only.
- **Expiry:** The default is 30 days. After that, create a new token.

#### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Project | `harbor-example/harbor` | The two parts after the host name in the address of the repository: owner and name. |

The environment variable for the token is `GITHUB_TOKEN`. See [Keep the token](#keep-the-token).

#### Copy issues with bd

To copy from GitHub, **Issues: Read-only** is enough. To copy to GitHub, the token needs **Issues: Read and write**.

`bd` reads the token from `GITHUB_TOKEN`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs GITHUB_TOKEN && export GITHUB_TOKEN
```

Sets the repository. **Changes data:** Saves the setting for this project.

```bash
bd config set github.repository "harbor-example/harbor"
```

Lists what would be copied from GitHub to Beads. Only reads.

```bash
bd github sync --pull-only --dry-run
```

Copies from GitHub to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd github sync --pull-only
```

Lists what would be copied for one bead. Only reads.

```bash
bd github sync --push-only --issues <bead> --dry-run
```

Copies one bead to GitHub. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in GitHub, where others see them.

```bash
bd github sync --push-only --issues <bead>
```

- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.

#### Problems with GitHub.com

| Message | Status | Cause and fix |
|---|---|---|
| GitHub does not accept the token | 401 | The token is incomplete, expired or revoked. Create a new one.<br>The token belongs to another GitHub. GitHub.com, `ghe.com` and your own server each have their own tokens. |
| This organization uses single sign-on | 403 | A classic token needs an extra approval: **Settings** > **Developer settings** > **Personal access tokens** > **Tokens (classic)** > **Configure SSO** > **Authorize**. Fine-grained tokens are approved when they are created. |
| The token may not read the issues | 403 | The permission **Issues: Read-only** is missing, or the organization blocks this kind of token. |
| GitHub does not find this project | 404 | GitHub gives the same answer for a private repository that the token may not read. Check **Resource owner** and **Repository access** of the token, and whether its approval is pending.<br>The name is wrong. Enter `owner/name`, without the address.<br>You are an outside collaborator. Fine-grained tokens do not cover that. Use a classic token with the scope `repo`, which also allows changes. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| GitHub sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| GitHub allows no more requests for now | 429 | GitHub allows 5,000 requests per hour and user. BeadSpec+ needs one request per 100 issues. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if GitHub names a time. |
| The answer does not look like GitHub |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [GitHub: Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), [GitHub: Tokens and single sign-on](https://docs.github.com/en/enterprise-cloud@latest/authentication/authenticating-with-single-sign-on/authorizing-a-personal-access-token-for-use-with-single-sign-on), [GitHub: Rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)

### GitHub with data residency

The address ends with ghe.com.

#### What you need

- An account that can read the issues of the repository.
- A fine-grained personal access token for the owner of the repository. If the organization requires approval, an owner of the organization has to approve the token first.

#### Create the token

1. Open your profile picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens**.
2. Select **Generate new token**. Enter a name and an expiration date.
3. Under **Resource owner**, select the user or organization that owns the repository.
4. Under **Repository access**, select **Only select repositories** and choose the repository.
5. Under **Permissions**, add the repository permission **Issues** with **Read-only**. GitHub adds **Metadata** automatically.
6. Select **Generate token** and copy it.

The page on your server: `https://harbor.ghe.com/settings/personal-access-tokens/new?name=BeadSpec&issues=read`

- **Rights:** Repository permission **Issues: Read-only**, for this repository only.
- **Expiry:** The default is 30 days. After that, create a new token.

#### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Address | `https://harbor.ghe.com` | The address of your GitHub in the browser, up to `ghe.com`. BeadSpec+ changes it to the address for programs, `https://api.harbor.ghe.com`. |
| Project | `harbor-example/harbor` | The two parts after the host name in the address of the repository: owner and name. |

The environment variable for the token is `GITHUB_TOKEN`. See [Keep the token](#keep-the-token).

#### Copy issues with bd

To copy from GitHub, **Issues: Read-only** is enough. To copy to GitHub, the token needs **Issues: Read and write**.

`bd` reads the token from `GITHUB_TOKEN`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs GITHUB_TOKEN && export GITHUB_TOKEN
```

These variables are also necessary. `bd` sends the token to an address only if a variable confirms it. On macOS and Linux, use `export NAME="value"` in the same terminal. On Windows, add them to the variables of your account.

- `GITHUB_API_URL`: `https://api.harbor.ghe.com`

Sets the address of the API. **Changes data:** Saves the setting for this project.

```bash
bd config set github.url "https://api.harbor.ghe.com"
```

Sets the repository. **Changes data:** Saves the setting for this project.

```bash
bd config set github.repository "harbor-example/harbor"
```

Lists what would be copied from GitHub to Beads. Only reads.

```bash
bd github sync --pull-only --dry-run
```

Copies from GitHub to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd github sync --pull-only
```

Lists what would be copied for one bead. Only reads.

```bash
bd github sync --push-only --issues <bead> --dry-run
```

Copies one bead to GitHub. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in GitHub, where others see them.

```bash
bd github sync --push-only --issues <bead>
```

- Do not copy to this GitHub with bd 1.4.2 or older. It recognizes its own issues only on `github.com`, so each copy creates the same issue again. Copying from GitHub works.
- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.

#### Problems with GitHub with data residency

| Message | Status | Cause and fix |
|---|---|---|
| GitHub does not accept the token | 401 | The token is incomplete, expired or revoked. Create a new one.<br>The token belongs to another GitHub. GitHub.com, `ghe.com` and your own server each have their own tokens. |
| This organization uses single sign-on | 403 | A classic token needs an extra approval: **Settings** > **Developer settings** > **Personal access tokens** > **Tokens (classic)** > **Configure SSO** > **Authorize**. Fine-grained tokens are approved when they are created. |
| The token may not read the issues | 403 | The permission **Issues: Read-only** is missing, or the organization blocks this kind of token. |
| GitHub does not find this project | 404 | GitHub gives the same answer for a private repository that the token may not read. Check **Resource owner** and **Repository access** of the token, and whether its approval is pending.<br>The name is wrong. Enter `owner/name`, without the address.<br>You are an outside collaborator. Fine-grained tokens do not cover that. Use a classic token with the scope `repo`, which also allows changes. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| GitHub sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| GitHub allows no more requests for now | 429 | GitHub limits the requests per hour and user. BeadSpec+ needs one request per 100 issues. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if GitHub names a time. |
| The answer does not look like GitHub |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [GitHub: REST API on ghe.com](https://docs.github.com/en/enterprise-cloud@latest/rest/using-the-rest-api/getting-started-with-the-rest-api), [GitHub: Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)

### GitHub Enterprise Server

Your company runs GitHub on its own address.

#### What you need

- An account that can read the issues of the repository.
- A fine-grained personal access token for the owner of the repository. If the organization requires approval, an owner of the organization has to approve the token first.
- A connection to the server, often through the VPN of the company.

#### Create the token

1. Open your profile picture > **Settings** > **Developer settings** > **Personal access tokens** > **Fine-grained tokens**.
2. Select **Generate new token**. Enter a name and an expiration date.
3. Under **Resource owner**, select the user or organization that owns the repository.
4. Under **Repository access**, select **Only select repositories** and choose the repository.
5. Under **Permissions**, add the repository permission **Issues** with **Read-only**. GitHub adds **Metadata** automatically.
6. Select **Generate token** and copy it.

The page on your server: `https://github.company.example/settings/personal-access-tokens/new?name=BeadSpec&issues=read`

- **Rights:** Repository permission **Issues: Read-only**, for this repository only. If your server has no fine-grained tokens, use a classic token with the scope `repo`. That scope also allows changes.
- **Expiry:** You choose the date. An administrator can set a maximum.

#### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Address | `https://github.company.example` | The address of your GitHub in the browser, only up to the host name and port. BeadSpec+ adds `/api/v3`. |
| Project | `harbor-example/harbor` | The two parts after the host name in the address of the repository: owner and name. |

The environment variable for the token is `GITHUB_TOKEN`. See [Keep the token](#keep-the-token).

#### Copy issues with bd

To copy from GitHub, **Issues: Read-only** is enough. To copy to GitHub, the token needs **Issues: Read and write**.

`bd` reads the token from `GITHUB_TOKEN`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs GITHUB_TOKEN && export GITHUB_TOKEN
```

These variables are also necessary. `bd` sends the token to an address only if a variable confirms it. On macOS and Linux, use `export NAME="value"` in the same terminal. On Windows, add them to the variables of your account.

- `GITHUB_API_URL`: `https://github.company.example/api/v3`

Sets the address of the API. **Changes data:** Saves the setting for this project.

```bash
bd config set github.url "https://github.company.example/api/v3"
```

Sets the repository. **Changes data:** Saves the setting for this project.

```bash
bd config set github.repository "harbor-example/harbor"
```

Lists what would be copied from GitHub to Beads. Only reads.

```bash
bd github sync --pull-only --dry-run
```

Copies from GitHub to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd github sync --pull-only
```

Lists what would be copied for one bead. Only reads.

```bash
bd github sync --push-only --issues <bead> --dry-run
```

Copies one bead to GitHub. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in GitHub, where others see them.

```bash
bd github sync --push-only --issues <bead>
```

- Do not copy to this GitHub with bd 1.4.2 or older. It recognizes its own issues only on `github.com`, so each copy creates the same issue again. Copying from GitHub works.
- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.

#### Problems with GitHub Enterprise Server

| Message | Status | Cause and fix |
|---|---|---|
| GitHub does not accept the token | 401 | The token is incomplete, expired or revoked. Create a new one.<br>The token belongs to another GitHub. GitHub.com, `ghe.com` and your own server each have their own tokens. |
| This organization uses single sign-on | 403 | A classic token needs an extra approval: **Settings** > **Developer settings** > **Personal access tokens** > **Tokens (classic)** > **Configure SSO** > **Authorize**. Fine-grained tokens are approved when they are created. |
| The token may not read the issues | 403 | The permission **Issues: Read-only** is missing, or the organization blocks this kind of token. |
| GitHub does not find this project | 404 | GitHub gives the same answer for a private repository that the token may not read. Check **Resource owner** and **Repository access** of the token, and whether its approval is pending.<br>The name is wrong. Enter `owner/name`, without the address.<br>You are an outside collaborator. Fine-grained tokens do not cover that. Use a classic token with the scope `repo`, which also allows changes. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| GitHub sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| GitHub allows no more requests for now | 429 | An administrator of the server sets the limit. BeadSpec+ needs one request per 100 issues. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if GitHub names a time. |
| The answer does not look like GitHub |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [GitHub Enterprise Server: Personal access tokens](https://docs.github.com/en/enterprise-server@latest/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), [GitHub Enterprise Server: REST API for issues](https://docs.github.com/en/enterprise-server@latest/rest/issues/issues)

## GitLab

### GitLab.com

The address starts with gitlab.com.

#### What you need

- An account with at least the role Guest in the project. Confidential issues need the role Planner or higher.
- A personal access token. With GitLab Premium or Ultimate, a project access token works too. A Maintainer creates it in the project under **Settings** > **Access tokens**.

#### Create the token

1. Open your avatar > **Edit profile** > **Access** > **Personal access tokens**.
2. Select **Generate token** > **Legacy token**. Older versions of GitLab have the button **Add new token**.
3. Enter a name and an expiration date.
4. Select the scope **read_api** only.
5. Select **Generate token** and copy it.

Page: <https://gitlab.com/-/user_settings/personal_access_tokens?name=BeadSpec&scopes=read_api>

- **Rights:** Scope **read_api**. It allows reading everything that your account can read. A project access token is limited to one project.
- **Expiry:** Without a date, the token expires after 365 days.

#### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Project | `harbor-example/apps/harbor` | The path in the address of the project, with all groups and subgroups. The number of the project does not work. |

The environment variable for the token is `GITLAB_TOKEN`. See [Keep the token](#keep-the-token).

#### Copy issues with bd

To copy from GitLab, the scope **read_api** is enough. To copy to GitLab, the token needs the scope **api**.

`bd` reads the token from `GITLAB_TOKEN`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs GITLAB_TOKEN && export GITLAB_TOKEN
```

Sets the address, without a slash at the end. **Changes data:** Saves the setting for this project.

```bash
bd config set gitlab.url "https://gitlab.com"
```

Sets the project. Its path and its number both work. **Changes data:** Saves the setting for this project.

```bash
bd config set gitlab.project_id "harbor-example/apps/harbor"
```

Lists what would be copied from GitLab to Beads. Only reads.

```bash
bd gitlab sync --pull-only --dry-run
```

Copies from GitLab to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd gitlab sync --pull-only
```

Lists what would be copied for one bead. Only reads.

```bash
bd gitlab sync --push-only --issues <bead> --dry-run
```

Copies one bead to GitLab. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in GitLab, where others see them.

```bash
bd gitlab sync --push-only --issues <bead>
```

- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.
- A refused copy to the tracker ends without an error code. Read the warnings in the output.

#### Problems with GitLab.com

| Message | Status | Cause and fix |
|---|---|---|
| GitLab does not accept the token | 401 | The token is incomplete, expired or revoked. Create a new one.<br>The token belongs to another GitLab. Each server has its own tokens. |
| The token may not read the issues | 403 | The scope **read_api** is missing. The scopes `read_user` and `read_repository` are not enough. |
| GitLab does not find this project | 404 | GitLab gives the same answer for a private project that the token may not read. Your account, or the project access token, needs at least the role Guest.<br>The path is incomplete. Enter all groups and subgroups, such as `group/subgroup/name`.<br>GitLab is in a folder of the server. Enter the address with that folder, such as `https://company.example/gitlab`. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| GitLab sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| GitLab allows no more requests for now | 429 | GitLab.com limits the requests per minute and user. BeadSpec+ needs one request per 100 issues. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if GitLab names a time. |
| The answer does not look like GitLab |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [GitLab: Personal access tokens](https://docs.gitlab.com/user/profile/personal_access_tokens/), [GitLab: Project access tokens](https://docs.gitlab.com/user/project/settings/project_access_tokens/), [GitLab: Permissions](https://docs.gitlab.com/user/permissions/), [GitLab.com: Rate limits](https://docs.gitlab.com/user/gitlab_com/rate_limits/)

### Self-managed or Dedicated

The address belongs to your company, or ends with gitlab-dedicated.com.

#### What you need

- An account with at least the role Guest in the project. Confidential issues need the role Planner or higher.
- A personal access token, or a project access token that a Maintainer creates in the project under **Settings** > **Access tokens**. Both are available with every licence.
- A connection to the server, often through the VPN of the company.

#### Create the token

1. Open your avatar > **Edit profile** > **Access** > **Personal access tokens**.
2. Select **Generate token** > **Legacy token**. Older versions of GitLab have the button **Add new token**.
3. Enter a name and an expiration date.
4. Select the scope **read_api** only.
5. Select **Generate token** and copy it.

The page on your server: `https://gitlab.company.example/-/user_settings/personal_access_tokens?name=BeadSpec&scopes=read_api`

- **Rights:** Scope **read_api**. It allows reading everything that your account can read. A project access token is limited to one project.
- **Expiry:** Without a date, the token expires after 365 days. An administrator can change the maximum.

#### Enter in BeadSpec+

| Field | Example | Where to find it |
|---|---|---|
| Address | `https://gitlab.company.example` | The address of your GitLab in the browser, without the project. If GitLab is in a folder, include it: `https://company.example/gitlab`. GitLab Dedicated has an address such as `https://harbor.gitlab-dedicated.com`, or one of your company. |
| Project | `harbor-example/apps/harbor` | The path in the address of the project, with all groups and subgroups. The number of the project does not work. |

The environment variable for the token is `GITLAB_TOKEN`. See [Keep the token](#keep-the-token).

#### Copy issues with bd

To copy from GitLab, the scope **read_api** is enough. To copy to GitLab, the token needs the scope **api**.

`bd` reads the token from `GITLAB_TOKEN`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use `bd`, paste the token and press Enter:

```bash
read -rs GITLAB_TOKEN && export GITLAB_TOKEN
```

These variables are also necessary. `bd` sends the token to an address only if a variable confirms it. On macOS and Linux, use `export NAME="value"` in the same terminal. On Windows, add them to the variables of your account.

- `GITLAB_URL`: `https://gitlab.company.example`

Sets the address, without a slash at the end. **Changes data:** Saves the setting for this project.

```bash
bd config set gitlab.url "https://gitlab.company.example"
```

Sets the project. Its path and its number both work. **Changes data:** Saves the setting for this project.

```bash
bd config set gitlab.project_id "harbor-example/apps/harbor"
```

Lists what would be copied from GitLab to Beads. Only reads.

```bash
bd gitlab sync --pull-only --dry-run
```

Copies from GitLab to Beads. **Changes data:** Adds and updates issues in Beads.

```bash
bd gitlab sync --pull-only
```

Lists what would be copied for one bead. Only reads.

```bash
bd gitlab sync --push-only --issues <bead> --dry-run
```

Copies one bead to GitLab. Without `--issues`, all beads are copied. **Changes data:** Adds and updates issues in GitLab, where others see them.

```bash
bd gitlab sync --push-only --issues <bead>
```

- Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.
- Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.
- A refused copy to the tracker ends without an error code. Read the warnings in the output.

#### Problems with Self-managed or Dedicated

| Message | Status | Cause and fix |
|---|---|---|
| GitLab does not accept the token | 401 | The token is incomplete, expired or revoked. Create a new one.<br>The token belongs to another GitLab. Each server has its own tokens. |
| The token may not read the issues | 403 | The scope **read_api** is missing. The scopes `read_user` and `read_repository` are not enough. |
| GitLab does not find this project | 404 | GitLab gives the same answer for a private project that the token may not read. Your account, or the project access token, needs at least the role Guest.<br>The path is incomplete. Enter all groups and subgroups, such as `group/subgroup/name`.<br>GitLab is in a folder of the server. Enter the address with that folder, such as `https://company.example/gitlab`. |
| ... cannot be reached |  | The host name is wrong. Compare it with the address in your browser.<br>The server is reachable only inside the network of your company. Connect the VPN.<br>Your network requires a proxy. Set `HTTPS_PROXY`, such as `http://proxy.company.example:8080`, and start BeadSpec+ again. |
| The certificate of ... is not accepted |  | The authority of your company is missing on this computer. Ask your IT department for its certificate. On Windows it belongs in **Trusted Root Certification Authorities**, on macOS in the **System** keychain with **Always Trust**. On Debian and Ubuntu, copy the `.crt` file to `/usr/local/share/ca-certificates` and run `sudo update-ca-certificates`. On Fedora, copy it to `/etc/pki/ca-trust/source/anchors` and run `sudo update-ca-trust`.<br>The certificate has expired or belongs to another host name. An administrator has to renew it. |
| The proxy of your network asks for a sign-in |  | Put the user name and password into `HTTPS_PROXY`: `http://user:password@proxy.company.example:8080`. Proxies that accept only a Windows sign-in do not work. |
| GitLab sends BeadSpec+ to another address | 301 to 308 | The address or the name of the project has changed, or a sign-in page of your company is in front of the server. BeadSpec+ does not follow redirects, so that the token reaches no other host. |
| GitLab allows no more requests for now | 429 | An administrator of the server sets the limit. BeadSpec+ needs one request per 100 issues. BeadSpec+ waits up to 10 seconds. After that, the message says when to try again, if GitLab names a time. |
| The answer does not look like GitLab |  | The address leads to another program, or a proxy or sign-in page answers in place of the server. Open the address in your browser. |

Documentation: [GitLab: Personal access tokens](https://docs.gitlab.com/user/profile/personal_access_tokens/), [GitLab: Project access tokens](https://docs.gitlab.com/user/project/settings/project_access_tokens/), [GitLab: Permissions](https://docs.gitlab.com/user/permissions/), [GitLab: Installation in a folder](https://docs.gitlab.com/install/relative_url/), [GitLab Dedicated](https://docs.gitlab.com/subscriptions/gitlab_dedicated/)

## Keep the token

BeadSpec+ keeps a token that you enter in memory until you close the app. It never saves it. To avoid entering it again after each start, set the environment variable of your tracker. A token entered in BeadSpec+ takes precedence over the variable.

### Windows

1. Open the Start menu, search for **environment variables** and select **Edit environment variables for your account**.
2. Under **User variables**, select **New**.
3. Enter `GITHUB_TOKEN` as the name and the token as the value. Confirm with **OK**.
4. Close BeadSpec+ completely and start it again.

Windows stores the value unencrypted in your user account. BeadSpec+ for Windows reads the variables of Windows. `bd` inside WSL reads those of the Linux system there.

### macOS

1. Run this command in Terminal, paste the token and press Enter. The token is not shown.
2. Quit BeadSpec+ and open it again.

```bash
read -rs TOKEN && launchctl setenv GITHUB_TOKEN "$TOKEN"; unset TOKEN
```

The variable is gone after a restart of the Mac. An `export` in `~/.zshrc` has no effect on apps that are opened from the Dock or Finder.

### Linux

1. Run this command in a terminal, paste the token and press Enter. The token is not shown.
2. Start BeadSpec+ from the same terminal.

```bash
read -rs GITHUB_TOKEN && export GITHUB_TOKEN
```

The variable is gone when the terminal closes. On desktops with systemd, the line `GITHUB_TOKEN=token` in a file such as `~/.config/environment.d/beadspec.conf` keeps it. Make the file readable for you only, then sign out and in again.

The examples use GitHub. The other names are `LINEAR_API_KEY`, `JIRA_API_TOKEN` and `GITLAB_TOKEN`.

## Test the connection

1. Save the connection. BeadSpec+ shows the host that will receive the token, and does not contact it yet.
2. Select **Read from GitHub**. BeadSpec+ sends requests only when you select this button.
3. If it works, the page shows the number of issues, the host and the time. Otherwise a message names the problem.

## What is compared

- A bead belongs to an issue if its field `external_ref` names that issue. BeadSpec+ never guesses a pair from similar titles.
- The title, the status and the priority of each pair are compared.
- Assignees and labels of the tracker are shown, but not compared. Descriptions, comments, attachments and links between issues are not read.
- At most 10,000 issues are read, the most recently changed first.

**Linear:** The priorities Urgent, High, Medium and Low correspond to P0 to P3. An issue without a priority is not compared by priority.

**Jira:** The priorities Highest, High, Medium, Low and Lowest correspond to P0 to P4. Priorities with other names are not compared. The status is compared by its category: to do, in progress or done.

**GitHub:** GitHub has no priority, and does not record that work has started. BeadSpec+ does not report these as differences. The label `status::in_progress`, which `bd` sets, counts as started. Pull requests are left out.

**GitLab:** GitLab has no priority that BeadSpec+ compares, and does not record that work has started. BeadSpec+ does not report these as differences. The label `status::in_progress`, which `bd` sets, counts as started.

## Own servers, certificates and proxies

- **Address:** only `https://` is accepted, because the token would otherwise be readable on the way. Another port and a folder are possible, such as `https://company.example:8443/jira`.
- **Certificates of your company:** BeadSpec+ uses the certificates that the system trusts: the certificate store of Windows, the keychain of macOS, and the CA certificates of the Linux distribution. On Linux, `SSL_CERT_FILE` can name a PEM file to use in place of them.
- **Proxy:** BeadSpec+ uses `HTTPS_PROXY` and `NO_PROXY`, and otherwise the proxy address in the settings of Windows or macOS. A user name and password can be part of `HTTPS_PROXY`.
- **Not supported:** certificates that identify you to the server (mTLS), automatic proxy configuration (PAC files), proxies that need a Windows sign-in, and a sign-in page in front of the server.

## How copying works

BeadSpec+ never copies issues. The command-line program `bd` does that, in a terminal in the folder of the project. It has its own settings and reads the token from an environment variable. After a copy, the issues appear in BeadSpec+ with their link.
