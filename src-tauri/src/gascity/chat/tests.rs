use super::*;

#[test]
fn a_token_is_checked_by_its_form_and_never_printed() {
    let problem = "wrong";
    let token = Secret::read(" xoxb-1234567890-abc ", "xoxb-", problem)
        .unwrap()
        .unwrap();
    assert_eq!(token.0, "xoxb-1234567890-abc");
    assert_eq!(format!("{token:?}"), "Secret(hidden)");
    assert!(Secret::read("  ", "xoxb-", problem).unwrap().is_none());
    for wrong in [
        "xapp-1234567890",
        "xoxb-",
        "xoxb-1234567890\nGC_X=1",
        "xoxb-12345678'; id",
    ] {
        assert_eq!(Secret::read(wrong, "xoxb-", problem).unwrap_err(), problem);
    }
    assert_eq!(
        workspace_id("T0HARBOR1").unwrap().as_deref(),
        Some("T0HARBOR1")
    );
    for wrong in ["harbor", "T1", "T0harbor", "T0HARBOR 1"] {
        assert!(workspace_id(wrong).is_err(), "{wrong}");
    }
}

#[cfg(windows)]
#[tokio::test]
async fn a_city_on_windows_itself_is_not_supported() {
    let chat = Chat::default().inspect(r"C:\harbor").await.unwrap();
    assert_eq!(chat.blocker, Some(ChatBlocker::Windows));
    let action = ChatAction::Restart;
    assert!(Chat::default()
        .preview(r"C:\harbor", &action)
        .await
        .is_err());
}

#[cfg(unix)]
mod with_fake_programs {
    use super::*;
    use crate::test_programs::write_program;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

    /// A computer with one city, a `gc` that keeps notes, and a background service.
    struct Harbor {
        root: tempfile::TempDir,
        chat: Chat,
    }

    const BOT: &str = "xoxb-000000000000-testonly";
    const APP: &str = "xapp-1-A000-000000000000-testonly";

    /// Writes down its arguments and the names and values it gets, and changes the
    /// configuration the way `gc` does.
    const GC: &str = r#"#!/bin/sh
root=ROOT
case "$1 $2" in
  'version --json') echo '{"version":"1.5.3"}'; exit ;;
  'supervisor install')
    echo "supervisor install" >>"$root/calls"
    env >"$root/service-env"
    {
      echo '[Service]'
      echo "Environment=GC_HOME=\"$HOME/.gc\""
      echo "Environment=PATH=\"$PATH\""
      for name in $(echo "$GC_SUPERVISOR_ENV" | tr ',' ' '); do
        value=$(sed -n "s/^$name=//p" "$HOME/.gc/secrets.env" 2>/dev/null)
        eval "own=\${$name:-}"
        value=${own:-$value}
        value=$(printf '%s' "$value" | sed 's/[\\"]/\\&/g')
        [ -z "$value" ] || printf '%s\n' "Environment=$name=\"$value\""
      done
    } >"$HOME/.config/systemd/user/gascity-supervisor.service"
    exit ;;
esac
case "$3" in
  # The program of a pack gets every argument, also --city.
  slack|discord|github) ;;
  *) if [ "$1" = --city ]; then shift 2; fi ;;
esac
case "$1 $2" in
  'discord status') cat "$root/discord.json"; exit ;;
  'github status') echo 'App: none'; exit ;;
  'agent list') echo '{"agents":[{"qualified_name":"mayor"},{"qualified_name":"harbor/lead"},{"qualified_name":"harbor/polecat"},{"qualified_name":"harbor/core.control-dispatcher"}]}'; exit ;;
  'config show') cat "$root/config.json"; exit ;;
  'service list') cat "$root/services.json"; exit ;;
esac
case $1 in
  discord) echo "$*|$GC_API_BASE_URL$GC_SUPERVISOR_API_BASE_URL|${PWD##*/}" >>"$root/calls" ;;
  *) echo "$*|$GC_API_BASE_URL" >>"$root/calls" ;;
esac
case "$*" in *'/dev/stdin') cat >"$root/token" ;; esac
[ ! -f "$root/fail" ] || { cat "$root/fail" >&2; exit 1; }
case "$1 $2" in
  'import add'|'import remove')
    case "$*" in *discord*)
      if [ "$2" = add ]; then cp "$root/config-discord.json" "$root/config.json"; else cp "$root/config-plain.json" "$root/config.json"; fi
      exit ;;
    esac ;;
esac
case "$1 $2" in
  'import add') cp "$root/config-slack.json" "$root/config.json" ;;
  'import remove') cp "$root/config-plain.json" "$root/config.json" ;;
esac
"#;

    fn config(imports: &str, routes: &str) -> String {
        format!(
            r#"{{"ok":true,"config":{{"Imports":{{"core":{{"Source":"https://github.com/gastownhall/gascity/tree/main/core"}}{imports}}},
            "NamedSessions":[{{"Name":"","Template":"mayor","Dir":""}},{{"Name":"lead","Template":"x","Dir":"harbor"}}],
            "Agents":[{{"Name":"mayor","Env":{{"KEY":"hidden-agent-value"}}}}],"ExtMsg":{{"DefaultRoutes":{routes}}}}}}}"#
        )
    }

    const SLACK: &str = r#","slack":{"Source":"https://github.com/gastownhall/gascity-packs/tree/main/slack-channel","Version":"0.1.2"}"#;
    const DISCORD: &str =
        r#","discord":{"Source":"https://github.com/gastownhall/gascity-packs/tree/main/discord"}"#;
    const ROUTE: &str = r#"[{"Provider":"slack","AccountID":"","Agent":"mayor"}]"#;

    impl Harbor {
        fn new() -> Self {
            let root = tempfile::tempdir().unwrap();
            let path = root.path();
            for folder in [
                "home/.gc",
                "home/.config/systemd/user",
                "Port City/.gc",
                "bin",
            ] {
                fs::create_dir_all(path.join(folder)).unwrap();
            }
            let place = path.to_str().unwrap().to_owned();
            write_program(&path.join("bin/gc"), GC.replace("ROOT", &place));
            write_program(&path.join("bin/systemctl"), "#!/bin/sh\nexit 0\n");
            write_program(&path.join("bin/uname"), "#!/bin/sh\necho Linux\n");
            for tool in ["go", "jq", "curl"] {
                write_program(&path.join("bin").join(tool), "#!/bin/sh\nexit 0\n");
            }
            // New enough for every pack, whatever this computer has.
            let real = ["/usr/bin/python3", "/bin/python3"];
            let real = real.iter().find(|path| Path::new(path).exists());
            write_program(
                &path.join("bin/python3"),
                format!(
                    "#!/bin/sh\n[ \"$1\" = -c ] && exit 0\nexec {} \"$@\"\n",
                    real.unwrap_or(&"python3")
                ),
            );
            let harbor = Self {
                chat: Chat {
                    home: Some(path.join("home")),
                    path: Some(format!("{place}/bin:/usr/bin:/bin")),
                    ..Chat::default()
                },
                root,
            };
            harbor.write("Port City/city.toml", "[workspace]\nname = \"port-city\"\n");
            harbor.write("config.json", &config("", "null"));
            harbor.write("config-plain.json", &config("", "null"));
            harbor.write("config-slack.json", &config(SLACK, ROUTE));
            harbor.write("config-discord.json", &config(DISCORD, "null"));
            harbor.write("services.json", r#"{"ok":true,"live":true,"services":[]}"#);
            harbor.write(
                "home/.config/systemd/user/gascity-supervisor.service",
                &format!(
                    "[Service]\nEnvironment=GC_HOME=\"{place}/home/.gc\"\nEnvironment=PATH=\"{place}/bin:/usr/bin:/bin\"\n\
                     Environment=OPENAI_API_KEY=\"a \\\"quoted\\\" \\\\ $value `id`\"\n"
                ),
            );
            harbor
        }

        fn write(&self, file: &str, text: &str) {
            let path = self.root.path().join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }

        fn read(&self, file: &str) -> String {
            fs::read_to_string(self.root.path().join(file)).unwrap_or_default()
        }

        fn city(&self) -> String {
            self.root
                .path()
                .join("Port City")
                .to_str()
                .unwrap()
                .to_owned()
        }

        async fn look(&self) -> CityChat {
            self.chat.inspect(&self.city()).await.unwrap()
        }

        async fn save(&self) -> CityChat {
            self.chat
                .save_values(&self.city(), BOT, APP, "T0HARBOR1")
                .await
                .unwrap()
        }

        async fn perform(&self, action: ChatAction) -> ChatResult {
            self.perform_with(action, "").await
        }

        async fn perform_with(&self, action: ChatAction, token: &str) -> ChatResult {
            let plan = self.chat.preview(&self.city(), &action).await.unwrap();
            self.chat
                .perform(&self.city(), &action, token, &plan.command)
                .await
                .unwrap()
        }

        /// As if the Slack service had started.
        fn running(&self, log: &str) {
            self.write(
                "services.json",
                r#"{"ok":true,"live":true,"services":[{"service_name":"slack-channel","local_state":"ready","state":"ready"}]}"#,
            );
            self.write(
                "Port City/.gc/services/slack-channel/logs/service.log",
                &format!("2026/12/24 10:00:00 starting gc-slack-channel-adapter inbound=x\n2026/12/24 10:00:03 socket mode: connected\n{log}"),
            );
        }
    }

    fn set_up() -> ChatAction {
        ChatAction::SetUp {
            agent: "mayor".into(),
        }
    }

    #[tokio::test]
    async fn a_new_city_is_described() {
        let harbor = Harbor::new();
        let chat = harbor.look().await;
        assert_eq!(chat.blocker, None);
        assert_eq!(chat.city_name, "port-city");
        assert_eq!(chat.agents, ["harbor/lead", "mayor"]);
        assert!(chat.city_running);
        assert_eq!(chat.slack.state, ChatState::NotSetUp);
        assert!(chat.slack.values.file.ends_with("/.gc/secrets.env"));
        assert!(!serde_json::to_string(&chat)
            .unwrap()
            .contains("hidden-agent-value"));
    }

    #[tokio::test]
    async fn blockers_have_names() {
        let harbor = Harbor::new();
        let nowhere = harbor.root.path().join("nowhere");
        let chat = harbor
            .chat
            .inspect(nowhere.to_str().unwrap())
            .await
            .unwrap();
        assert_eq!(chat.blocker, Some(ChatBlocker::NoCity));
        harbor.write("config.json", "broken");
        assert_eq!(harbor.look().await.blocker, Some(ChatBlocker::BadConfig));
        harbor.write(
            "config.json",
            &config("", "null").replace("NamedSessions", "Other"),
        );
        assert_eq!(harbor.look().await.blocker, Some(ChatBlocker::NoAgents));
        let unit = "home/.config/systemd/user/gascity-supervisor.service";
        fs::remove_file(harbor.root.path().join(unit)).unwrap();
        assert_eq!(harbor.look().await.blocker, Some(ChatBlocker::NoService));
        write_program(
            &harbor.root.path().join("bin/systemctl"),
            "#!/bin/sh\nexit 1\n",
        );
        assert_eq!(
            harbor.look().await.blocker,
            Some(ChatBlocker::NoServiceManager)
        );
        // Not with the files above: the computer that runs the tests can have a real gc.
        let facts = Facts {
            city_file: "[workspace]".into(),
            ..Facts::default()
        };
        let chat = facts.into_chat("/city", String::new());
        assert_eq!(chat.blocker, Some(ChatBlocker::NoGasCity));
    }

    #[tokio::test]
    async fn tokens_are_stored_privately_and_other_lines_stay() {
        let harbor = Harbor::new();
        harbor.write(
            "home/.gc/secrets.env",
            "# mine\nexport ANTHROPIC_API_KEY=\"keep me\"\n  export SLACK_BOT_TOKEN=xoxb-old\nLAST=1",
        );
        let chat = harbor.save().await;
        let stored = harbor.read("home/.gc/secrets.env");
        assert!(stored.starts_with("# mine\nexport ANTHROPIC_API_KEY=\"keep me\"\nLAST=1\n"));
        assert!(!stored.contains("xoxb-old"));
        for line in [
            "GC_CITY_NAME=port-city",
            "GC_API_BASE_URL=http://127.0.0.1:8372",
            &format!("SLACK_BOT_TOKEN={BOT}"),
            &format!("SLACK_APP_TOKEN={APP}"),
            "SLACK_WORKSPACE_ID=T0HARBOR1",
        ] {
            assert!(stored.lines().any(|stored| stored == line), "{line}");
        }
        let file = harbor.root.path().join("home/.gc/secrets.env");
        let mode = fs::metadata(file).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);

        assert_eq!(chat.slack.state, ChatState::Unfinished);
        assert!(chat.slack.values.bot_token && chat.slack.values.app_token);
        assert!(chat.slack.values.private && !chat.slack.values.applied);
        let answer = serde_json::to_string(&chat).unwrap();
        assert!(!answer.contains("testonly"), "{answer}");

        // An empty field keeps the stored token.
        harbor
            .chat
            .save_values(&harbor.city(), "", "", "T0HARBOR2")
            .await
            .unwrap();
        let stored = harbor.read("home/.gc/secrets.env");
        assert!(stored.contains(BOT) && stored.contains("T0HARBOR2"));

        harbor.chat.delete_values(&harbor.city()).await.unwrap();
        assert_eq!(
            harbor.read("home/.gc/secrets.env"),
            "# mine\nexport ANTHROPIC_API_KEY=\"keep me\"\nLAST=1\n"
        );
    }

    #[tokio::test]
    async fn tokens_are_not_stored_where_others_could_get_them() {
        let harbor = Harbor::new();
        let error = harbor
            .chat
            .save_values(&harbor.city(), BOT, "", "T0HARBOR1")
            .await
            .unwrap_err();
        assert!(error.contains("Fill in"), "{error}");

        let home = harbor.root.path().join("home/.gc");
        let git = std::process::Command::new("git")
            .args(["init", "-q"])
            .arg(&home)
            .status();
        assert!(git.unwrap().success());
        let save = || async {
            harbor
                .chat
                .save_values(&harbor.city(), BOT, APP, "T0HARBOR1")
                .await
        };
        let error = save().await.unwrap_err();
        assert!(error.contains("Git repository"), "{error}");
        assert!(!error.contains("testonly"));
        harbor.write("home/.gc/.gitignore", "secrets.env\n");
        save().await.unwrap();

        fs::rename(home.join("secrets.env"), harbor.root.path().join("shared")).unwrap();
        std::os::unix::fs::symlink(harbor.root.path().join("shared"), home.join("secrets.env"))
            .unwrap();
        assert!(save().await.unwrap_err().contains("link"));
    }

    #[tokio::test]
    async fn one_computer_connects_one_city() {
        let harbor = Harbor::new();
        harbor.write("home/.gc/secrets.env", "GC_CITY_NAME=other-city\n");
        let error = harbor
            .chat
            .save_values(&harbor.city(), BOT, APP, "T0HARBOR1")
            .await
            .unwrap_err();
        assert!(error.contains("other-city"), "{error}");

        // Its values are neither shown as those of this city nor deleted from here.
        let chat = harbor.chat.inspect(&harbor.city()).await.unwrap();
        assert_eq!(chat.slack.state, ChatState::NotSetUp);
        assert_eq!(chat.slack.values.other_city.as_deref(), Some("other-city"));
        let error = harbor.chat.delete_values(&harbor.city()).await.unwrap_err();
        assert!(error.contains("other-city"), "{error}");
    }

    #[tokio::test]
    async fn setting_up_runs_the_confirmed_commands_and_keeps_the_values_of_the_service() {
        let harbor = Harbor::new();
        harbor.save().await;
        let plan = harbor
            .chat
            .preview(&harbor.city(), &set_up())
            .await
            .unwrap();
        assert!(!plan.command.contains("testonly"));
        assert!(plan.command.contains("import add https://github.com/gastownhall/gascity-packs/tree/main/slack-channel --name slack --version 0.1.2"));
        assert_eq!(harbor.read("calls"), "");
        let wrong = harbor
            .chat
            .perform(&harbor.city(), &set_up(), "", "gc")
            .await;
        assert!(wrong.is_err());
        assert_eq!(harbor.read("calls"), "");

        let result = harbor.perform(set_up()).await;
        assert!(result.succeeded, "{result:?}");
        let calls = harbor.read("calls");
        assert!(calls.starts_with("import add "), "{calls}");
        assert!(calls.ends_with("supervisor install\n"), "{calls}");
        assert!(!calls.contains("testonly") && !result.output.contains("testonly"));
        assert!(harbor
            .read("Port City/city.toml")
            .ends_with("[[extmsg.default_route]]\nprovider = \"slack\"\nagent = \"mayor\"\n"));

        let env = harbor.read("service-env");
        assert!(
            env.lines()
                .any(|line| line == "OPENAI_API_KEY=a \"quoted\" \\ $value `id`"),
            "{env}"
        );
        // The names of this test run must not get into the service.
        assert!(!env.contains("CARGO"), "{env}");
        let chat = result.chat.unwrap();
        assert!(chat.slack.values.applied);
        assert_eq!(chat.slack.default_agent.as_deref(), Some("mayor"));
        assert_eq!(chat.slack.state, ChatState::Starting);

        harbor.running("");
        let chat = harbor.look().await;
        assert_eq!(chat.slack.state, ChatState::Running);
        assert!(chat.slack.connected);
    }

    #[tokio::test]
    async fn a_value_that_cannot_be_kept_stops_the_change() {
        let harbor = Harbor::new();
        harbor.save().await;
        let unit = "home/.config/systemd/user/gascity-supervisor.service";
        let before = harbor.read(unit) + "Environment=MULTI=\"one\\ntwo\"\n";
        harbor.write(unit, &before);
        let result = harbor.perform(set_up()).await;
        assert!(!result.succeeded);
        assert!(result.output.contains("MULTI"), "{}", result.output);
        assert_eq!(harbor.read(unit), before);
        assert!(!harbor.read("calls").contains("supervisor install"));
    }

    #[tokio::test]
    async fn launchd_values_are_kept_too() {
        let harbor = Harbor::new();
        write_program(
            &harbor.root.path().join("bin/uname"),
            "#!/bin/sh\necho Darwin\n",
        );
        let place = harbor.root.path().to_str().unwrap();
        harbor.write(
            "home/Library/LaunchAgents/com.gascity.supervisor.plist",
            &format!(
                "<dict>\n<key>Label</key>\n<string>com.gascity.supervisor</string>\n<key>EnvironmentVariables</key>\n<dict>\n\
                 <key>GC_HOME</key>\n<string>{place}/home/.gc</string>\n<key>PATH</key>\n<string>{place}/bin:/usr/bin:/bin</string>\n\
                 <key>OPENAI_API_KEY</key>\n<string>a &lt;b&gt; &amp;amp; &quot;c&quot; &apos;d&apos;</string>\n</dict>\n</dict>\n"
            ),
        );
        harbor.save().await;
        let result = harbor.perform(set_up()).await;
        assert!(result.succeeded, "{result:?}");
        let env = harbor.read("service-env");
        assert!(
            env.lines()
                .any(|line| line == "OPENAI_API_KEY=a <b> &amp; \"c\" 'd'"),
            "{env}"
        );
        assert!(env.contains(&format!("PATH={place}/bin:/usr/bin:/bin\n")));
    }

    #[tokio::test]
    async fn a_channel_is_connected_in_the_pack_and_in_gas_city() {
        let harbor = Harbor::new();
        harbor.save().await;
        harbor.perform(set_up()).await;
        harbor.running("");
        harbor.write("calls", "");
        let connect = ChatAction::Connect {
            channel: "C0HARBOR1".into(),
            agent: "harbor/lead".into(),
        };
        assert!(harbor.perform(connect).await.succeeded);
        assert_eq!(
            harbor.read("calls"),
            "slack bind-room C0HARBOR1 harbor/lead|http://127.0.0.1:8372\n\
             extmsg handoff --provider slack --account-id T0HARBOR1 --conversation-id C0HARBOR1 --kind room --to harbor/lead|http://127.0.0.1:8372\n"
        );
        for (channel, agent) in [("general", "mayor"), ("C0HARBOR1", "nobody")] {
            let action = ChatAction::Connect {
                channel: channel.into(),
                agent: agent.into(),
            };
            assert!(harbor.chat.preview(&harbor.city(), &action).await.is_err());
        }
    }

    #[tokio::test]
    async fn connected_channels_are_listed() {
        let harbor = Harbor::new();
        harbor.write(
            "Port City/.gc/slack-channel/channel_mappings.json",
            r#"{"T0HARBOR1:D0MAYOR01":{"workspace_id":"T0HARBOR1","channel_id":"D0MAYOR01","kind":"dm","session_ids":["mayor"]},
                "T0HARBOR1:C0HARBOR1":{"workspace_id":"T0HARBOR1","channel_id":"C0HARBOR1","kind":"room","session_ids":["harbor/lead"]}}"#,
        );
        let channels = harbor.look().await.slack.channels;
        assert_eq!(channels[0].id, "C0HARBOR1");
        assert_eq!(channels[0].agents, ["harbor/lead"]);
        assert!(channels[1].direct);
    }

    #[tokio::test]
    async fn a_refused_test_message_names_the_cause() {
        let harbor = Harbor::new();
        harbor.save().await;
        harbor.perform(set_up()).await;
        harbor.running("");
        harbor.write("fail", "{\"ok\":false,\"error\":\"slack: not_in_channel\"}");
        let action = ChatAction::SendTest {
            channel: "C0HARBOR1".into(),
        };
        let result = harbor.perform(action).await;
        assert!(!result.succeeded);
        assert!(result.message.contains("/invite"), "{}", result.message);
    }

    #[tokio::test]
    async fn removing_deletes_the_values_everywhere() {
        let harbor = Harbor::new();
        harbor.save().await;
        harbor.perform(set_up()).await;
        let result = harbor.perform(ChatAction::Remove).await;
        assert!(result.succeeded, "{result:?}");
        let unit = harbor.read("home/.config/systemd/user/gascity-supervisor.service");
        assert!(
            !unit.contains("SLACK") && !unit.contains("testonly"),
            "{unit}"
        );
        assert!(unit.contains("OPENAI_API_KEY"));
        assert_eq!(harbor.read("home/.gc/secrets.env"), "");
        assert!(!harbor.read("Port City/city.toml").contains("slack"));
        assert_eq!(result.chat.unwrap().slack.state, ChatState::NotSetUp);
    }

    #[tokio::test]
    async fn values_lost_by_a_start_from_another_shell_are_a_failure() {
        let harbor = Harbor::new();
        harbor.save().await;
        harbor.perform(set_up()).await;
        harbor.running("");
        let unit = "home/.config/systemd/user/gascity-supervisor.service";
        let without: String = harbor
            .read(unit)
            .lines()
            .filter(|line| !line.contains("SLACK"))
            .map(|line| format!("{line}\n"))
            .collect();
        harbor.write(unit, &without);
        harbor.write(
            "services.json",
            r#"{"ok":true,"live":true,"services":[{"service_name":"slack-channel","local_state":"degraded","reason":"exited"}]}"#,
        );
        let slack = harbor.look().await.slack;
        assert_eq!(slack.state, ChatState::Failed);
        assert_eq!(slack.problem, Some(ChatProblem::ValuesMissing));
    }

    #[tokio::test]
    async fn a_pack_that_cannot_work_is_named() {
        let harbor = Harbor::new();
        harbor.save().await;
        harbor.perform(set_up()).await;
        harbor.running("");
        harbor.write("config.json", &config(SLACK, "null"));
        assert_eq!(
            harbor.look().await.slack.problem,
            Some(ChatProblem::NoRoute)
        );
        let other_name = SLACK.replace("\"slack\"", "\"slack-channel\"");
        harbor.write("config.json", &config(&other_name, ROUTE));
        assert_eq!(
            harbor.look().await.slack.problem,
            Some(ChatProblem::WrongName)
        );
        let full = SLACK.replace("main/slack-channel", "main/slack-full");
        harbor.write("config.json", &config(&full, "null"));
        assert_eq!(
            harbor.look().await.slack.pack.unwrap().kind,
            ChatPackKind::SlackFull
        );
        let error = harbor
            .chat
            .preview(&harbor.city(), &set_up())
            .await
            .unwrap_err();
        assert!(error.contains("one Slack pack"), "{error}");
    }

    /// The answer of version 0.1.0 of the pack, shortened.
    const STATUS: &str = include_str!("discord_status.json");
    const SERVER: &str = "223456789012345678";
    const ROOM: &str = "323456789012345678";
    const DISCORD_TOKEN: &str = "MADE.UP-token_only.for-tests";

    fn with_discord() -> Harbor {
        let harbor = Harbor::new();
        harbor.write("config.json", &config(DISCORD, "null"));
        harbor.write("discord.json", STATUS);
        harbor.write(
            "services.json",
            r#"{"ok":true,"live":true,"services":[{"service_name":"discord-gateway","local_state":"ready"}]}"#,
        );
        harbor
    }

    async fn change(harbor: &Harbor, change: DiscordChange) -> ChatResult {
        harbor.perform(ChatAction::Discord { change }).await
    }

    async fn refused(harbor: &Harbor, change: DiscordChange) -> String {
        let action = ChatAction::Discord { change };
        let answer = harbor.chat.preview(&harbor.city(), &action).await;
        answer.unwrap_err()
    }

    fn bot(name: &str, servers: &[&str], with_token: bool) -> DiscordChange {
        DiscordChange::SaveBot {
            name: name.into(),
            application_id: "123456789012345678".into(),
            public_key: "0123456789abcdef".repeat(4),
            servers: servers.iter().map(|id| (*id).to_owned()).collect(),
            channels: vec![],
            roles: vec![],
            with_token,
        }
    }

    fn connect(agents: &[&str], reads: DiscordReads, between_agents: bool) -> DiscordChange {
        DiscordChange::Connect {
            bot: String::new(),
            server: SERVER.into(),
            channel: ROOM.into(),
            agents: agents.iter().map(|name| (*name).to_owned()).collect(),
            reads,
            between_agents,
        }
    }

    #[tokio::test]
    async fn the_settings_of_discord_are_read() {
        let harbor = with_discord();
        let chat = harbor.look().await;
        assert_eq!(chat.slack.state, ChatState::NotSetUp);
        let discord = chat.discord;
        assert_eq!(
            discord.pack.unwrap().service_state.as_deref(),
            Some("ready")
        );
        assert!(discord.python);
        assert_eq!(discord.address, None);
        assert_eq!(discord.rigs, ["harbor"]);
        let setup = discord.setup.unwrap();
        let bots: Vec<_> = setup
            .bots
            .iter()
            .map(|bot| (bot.name.as_str(), bot.token, bot.state.as_deref()))
            .collect();
        assert_eq!(
            bots,
            [
                ("", true, Some("reconnecting")),
                ("nora", false, Some("starting"))
            ]
        );
        assert_eq!(setup.bots[0].servers, [SERVER]);
        let rooms: Vec<_> = setup
            .rooms
            .iter()
            .map(|room| (room.kind, room.reads, room.agents.join(" ")))
            .collect();
        assert_eq!(
            rooms,
            [
                (
                    DiscordRoomKind::Direct,
                    DiscordReads::Mentions,
                    "mayor".into()
                ),
                (
                    DiscordRoomKind::Room,
                    DiscordReads::Named,
                    "mayor harbor--lead".into()
                ),
                (
                    DiscordRoomKind::Launch,
                    DiscordReads::Mentions,
                    String::new()
                ),
            ]
        );
        assert_eq!(setup.fixes[0].channel.as_deref(), Some(ROOM));
        assert_eq!(setup.fixes[1].rig, "harbor");
        assert_eq!(setup.last_message.unwrap().status, "delivered");
    }

    #[tokio::test]
    async fn an_address_that_the_discord_pack_cannot_use_is_found() {
        let harbor = with_discord();
        let unit = "home/.config/systemd/user/gascity-supervisor.service";
        let plain = harbor.read(unit);
        for (line, address) in [
            (
                "GC_API_BASE_URL=\"http://127.0.0.1:8372\"",
                Some(DiscordAddress::Slack),
            ),
            (
                "GC_API_BASE_URL=\"http://127.0.0.1:8372/v0/city/port-city\"",
                None,
            ),
        ] {
            harbor.write(unit, &format!("{plain}Environment={line}\n[Install]\n"));
            assert_eq!(harbor.look().await.discord.address, address, "{line}");
        }
        harbor.write("home/.gc/supervisor.toml", "[supervisor]\nport = 9000\n");
        harbor.write(unit, &plain);
        assert_eq!(
            harbor.look().await.discord.address,
            Some(DiscordAddress::Moved)
        );
        harbor.write(
            unit,
            &format!("{plain}Environment=GC_SUPERVISOR_API_BASE_URL=\"http://127.0.0.1:9000\"\n"),
        );
        assert_eq!(harbor.look().await.discord.address, None);
    }

    #[tokio::test]
    async fn the_discord_pack_is_added_and_removed() {
        let harbor = Harbor::new();
        assert!(refused(&harbor, bot("", &[], true))
            .await
            .contains("Add the Discord pack"));
        let result = change(&harbor, DiscordChange::Install).await;
        assert!(result.succeeded, "{result:?}");
        assert!(result.chat.unwrap().discord.pack.is_some());
        assert_eq!(
            harbor.read("calls"),
            "import add https://github.com/gastownhall/gascity-packs/tree/main/discord --name discord|\n"
        );
        assert!(refused(&harbor, DiscordChange::Install)
            .await
            .contains("already"));
        let folder = "Port City/.gc/services/discord";
        harbor.write(&format!("{folder}/secrets/bot-token.txt"), DISCORD_TOKEN);
        harbor.write(&format!("{folder}/data/config.json"), "{}");
        let result = change(&harbor, DiscordChange::Remove).await;
        assert!(result.succeeded, "{result:?}");
        assert!(result.chat.unwrap().discord.pack.is_none());
        assert_eq!(harbor.read(&format!("{folder}/secrets/bot-token.txt")), "");
        assert_eq!(harbor.read(&format!("{folder}/data/config.json")), "{}");
    }

    #[tokio::test]
    async fn the_token_of_discord_is_only_passed_as_input() {
        let harbor = with_discord();
        let action = ChatAction::Discord {
            change: bot("", &[SERVER], true),
        };
        let shown = harbor.chat.preview(&harbor.city(), &action).await.unwrap();
        let city = harbor.city();
        for token in ["", "two words", "short"] {
            let answer = harbor
                .chat
                .perform(&city, &action, token, &shown.command)
                .await;
            assert!(answer.is_err(), "{token}");
        }
        assert_eq!(harbor.read("calls"), "");
        let result = harbor.perform_with(action, DISCORD_TOKEN).await;
        assert!(result.succeeded, "{result:?}");
        assert_eq!(harbor.read("token"), format!("{DISCORD_TOKEN}\n"));
        let calls = harbor.read("calls");
        assert_eq!(
            calls,
            format!(
                "discord import-app --application-id 123456789012345678 --public-key {} --guild-allowlist {SERVER} \
                 --channel-allowlist  --role-allowlist  --bot-token-file /dev/stdin|http://127.0.0.1:8372|Port City\n\
                 service restart discord-gateway|\n",
                "0123456789abcdef".repeat(4)
            )
        );
        assert!(!format!("{shown:?}{calls}{result:?}").contains(DISCORD_TOKEN));
    }

    #[tokio::test]
    async fn a_bot_keeps_its_token_and_says_when_it_has_no_limits() {
        let harbor = with_discord();
        let action = ChatAction::Discord {
            change: bot("", &[], false),
        };
        let plan = harbor.chat.preview(&harbor.city(), &action).await.unwrap();
        assert!(!plan.command.contains("token"), "{}", plan.command);
        assert!(plan.changes[0].contains("no limit"), "{:?}", plan.changes);
        assert!(refused(&harbor, bot("nora", &[], false))
            .await
            .contains("token"));
        assert!(refused(&harbor, bot("nora", &[], true))
            .await
            .contains("cannot change"));
        assert!(refused(&harbor, bot("Nora", &[], true))
            .await
            .contains("small letter"));
        assert!(refused(&harbor, bot("x", &["harbor"], true))
            .await
            .contains("server ID"));
    }

    #[tokio::test]
    async fn channels_of_discord_are_connected() {
        let harbor = with_discord();
        for wanted in [
            connect(&["mayor", "harbor/lead"], DiscordReads::Named, true),
            connect(&["mayor"], DiscordReads::Everything, false),
            DiscordChange::ConnectDirect {
                bot: "nora".into(),
                channel: ROOM.into(),
                agent: "harbor/lead".into(),
            },
            DiscordChange::Launch {
                server: SERVER.into(),
                channel: ROOM.into(),
            },
            DiscordChange::Fix {
                server: SERVER.into(),
                channel: Some(ROOM.into()),
                rig: "harbor".into(),
            },
            DiscordChange::OfferCommand {
                server: SERVER.into(),
            },
            DiscordChange::Test {
                id: format!("room:{ROOM}"),
            },
        ] {
            let result = change(&harbor, wanted).await;
            assert!(result.succeeded, "{result:?}");
        }
        let calls = harbor
            .read("calls")
            .replace("|http://127.0.0.1:8372|Port City", "");
        let calls: Vec<_> = calls
            .lines()
            .map(|line| line.strip_prefix("discord ").unwrap())
            .collect();
        assert_eq!(calls[..6], [
            format!("bind-room --guild-id {SERVER} --enable-ambient-read --disallow-untargeted-ambient-delivery --enable-peer-fanout {ROOM} mayor harbor--lead"),
            format!("bind-room --guild-id {SERVER} --enable-ambient-read --allow-untargeted-ambient-delivery --disable-peer-fanout {ROOM} mayor"),
            format!("bind-dm --app nora {ROOM} harbor--lead"),
            format!("enable-room-launch --guild-id {SERVER} {ROOM}"),
            format!("map-channel {SERVER} {ROOM} harbor/polecat"),
            format!("sync-commands {SERVER}"),
        ]);
        assert!(calls[6].starts_with(&format!("publish --binding room:{ROOM} --body ")));

        for (wanted, reason) in [
            (
                connect(&[], DiscordReads::Mentions, false),
                "Choose an agent",
            ),
            (
                connect(&["nobody"], DiscordReads::Mentions, false),
                "no named session",
            ),
            (
                connect(&["mayor", "harbor/lead"], DiscordReads::Everything, false),
                "Only one agent",
            ),
            (
                DiscordChange::Test {
                    id: "room:1".into(),
                },
                "not connected",
            ),
            (
                DiscordChange::Fix {
                    server: SERVER.into(),
                    channel: None,
                    rig: "dock".into(),
                },
                "polecat",
            ),
        ] {
            let error = refused(&harbor, wanted).await;
            assert!(error.contains(reason), "{error}");
        }
    }

    #[tokio::test]
    async fn entries_of_discord_are_taken_out_of_its_settings() {
        let harbor = with_discord();
        let folder = "Port City/.gc/services/discord";
        let status: serde_json::Value = serde_json::from_str(STATUS).unwrap();
        harbor.write(
            &format!("{folder}/data/config.json"),
            &status["config"].to_string(),
        );
        harbor.write(&format!("{folder}/data/locks/config.lock"), "");
        harbor.write(
            &format!("{folder}/secrets/bot-token-nora.txt"),
            DISCORD_TOKEN,
        );
        assert!(
            refused(&harbor, DiscordChange::ForgetBot { name: "".into() })
                .await
                .contains("Disconnect")
        );
        for wanted in [
            DiscordChange::Disconnect {
                id: format!("room:{ROOM}"),
            },
            DiscordChange::Disconnect {
                id: "launch-room:723456789012345678".into(),
            },
            DiscordChange::ForgetFix {
                id: format!("{SERVER}/harbor"),
            },
            DiscordChange::ForgetBot {
                name: "nora".into(),
            },
        ] {
            let result = change(&harbor, wanted).await;
            assert!(result.succeeded, "{result:?}");
        }
        let left: serde_json::Value =
            serde_json::from_str(&harbor.read(&format!("{folder}/data/config.json"))).unwrap();
        assert_eq!(left["chat"]["bindings"].as_object().unwrap().len(), 1);
        assert_eq!(left["chat"]["launchers"], serde_json::json!({}));
        assert_eq!(left["rigs"], serde_json::json!({}));
        assert_eq!(left["channels"], status["config"]["channels"]);
        assert_eq!(left["apps"], serde_json::json!({}));
        assert_eq!(left["policy"], status["config"]["policy"]);
        assert_eq!(
            harbor.read(&format!("{folder}/secrets/bot-token-nora.txt")),
            ""
        );
        assert_eq!(harbor.read("calls"), "service restart discord-gateway|\n");
    }

    #[tokio::test]
    async fn repositories_of_the_github_pack_are_connected() {
        let harbor = Harbor::new();
        harbor.write(
            "services.json",
            r#"{"ok":true,"live":true,"services":[
              {"service_name":"github-webhook","local_state":"ready","url":"https://github.port.example"},
              {"service_name":"github-admin","local_state":"starting","reason":"waiting"}]}"#,
        );
        for tool in ["python3", "openssl"] {
            write_program(
                &harbor.root.path().join("bin").join(tool),
                "#!/bin/sh\nexit 0\n",
            );
        }
        let city = harbor.city();
        let github = harbor.chat.inspect_github(&city).await.unwrap();
        assert!(github.running);
        assert_eq!(github.missing, Vec::<String>::new());
        assert_eq!(github.agents, ["harbor/lead", "harbor/polecat"]);
        assert_eq!(github.status.as_deref(), Some("App: none\n"));
        let webhook = github.webhook.unwrap();
        assert!(webhook.ready);
        assert_eq!(
            webhook.address.as_deref(),
            Some("https://github.port.example")
        );
        let admin = github.admin.unwrap();
        assert_eq!(
            (admin.ready, admin.reason.as_deref()),
            (false, Some("waiting"))
        );
        assert_eq!(
            github.page.as_deref(),
            Some("http://127.0.0.1:8372/v0/city/port-city/svc/github-admin/")
        );

        let rules = "Port City/config/github-intake/rules.toml";
        let save = ChatAction::Github {
            change: GitHubChange::Save {
                repository: "demo/port".into(),
                users: vec!["rosa".into()],
                installation: "".into(),
                address: "@lead".into(),
                agent: "harbor/lead".into(),
            },
        };
        let result = harbor.perform(save.clone()).await;
        assert!(result.succeeded, "{result:?}");
        assert!(harbor.read(rules).contains("full_name = \"demo/port\""));
        assert_eq!(
            harbor.read("calls"),
            "service restart github-webhook|\nservice restart github-admin|\n"
        );
        let github = harbor.chat.inspect_github(&city).await.unwrap();
        assert_eq!(github.repositories[0].agents[0].agent, "lead");
        assert!(
            harbor.chat.preview(&city, &save).await.is_err(),
            "nothing changes"
        );

        let forget = ChatAction::Github {
            change: GitHubChange::Forget {
                repository: "demo/port".into(),
            },
        };
        // What another program writes in the meantime is not lost.
        let facts = harbor
            .chat
            .github(&TargetEnvironment::Local, &city)
            .await
            .unwrap();
        let old = github::plan(
            &facts,
            &city,
            &GitHubChange::Forget {
                repository: "demo/port".into(),
            },
        )
        .unwrap();
        harbor.write(rules, "version = 1\n");
        let output = harbor
            .chat
            .run(
                &TargetEnvironment::Local,
                &city,
                &old.script,
                CHANGE_TIMEOUT,
            )
            .await
            .unwrap();
        assert_ne!(output.exit_code, Some(0));
        assert_eq!(harbor.read(rules), "version = 1\n");
        assert!(harbor.chat.preview(&city, &forget).await.is_err());

        harbor.write(rules, "[broken");
        let github = harbor.chat.inspect_github(&city).await.unwrap();
        assert!(github.problem.unwrap().contains("not valid TOML"));
    }
}
