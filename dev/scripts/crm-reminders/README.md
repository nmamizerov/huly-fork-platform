> Legacy setup for front-0.7.426-4 only. For the embedded worker see [automatic CRM setup](../../../docs/huly-crm/README.md). Do not run both workers for the same workspace.

# Personal CRM reminders on CRM Test

The time plugin stores private ToDos in the crmReminders collection on issues, people and organizations. The current employee owns the ToDo. The server worker runs independently of the browser and delivers Huly Inbox notifications for one test employee. It does not send push notifications or email.

For Huly v0.7.426 with the gateway on 127.0.0.1:8087, install notify.py in /usr/local/lib/huly-crm-reminders and the unit in /etc/systemd/system. Supply /etc/huly-crm-reminders/account.json, readable only by root, with workspace (workspace UUID), account (account UUID), employee (Person ID), social (primary social ID), and token (workspace session for that account). Never commit credentials. Enable the unit with systemctl enable --now huly-crm-reminders after systemctl daemon-reload. Restart after rotating a session. Check journalctl -u huly-crm-reminders for failures.

The worker checks due tasks every 15 seconds and rechecks the owner, due time, target access and completion before sending. The Inbox ID derives from the user, ToDo and deadline. Archiving an alert preserves its ID. Permanently removing an alert while its task remains overdue can cause another delivery. Historical alerts remain when a task is completed or postponed. To disable delivery, stop and disable the unit. Tasks remain in Huly.
