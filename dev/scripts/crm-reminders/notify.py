"""Deliver personal CRM ToDos to Huly Inbox via the self-hosted v0.7 REST API."""
import hashlib
import json
import logging
import os
from pathlib import Path
import secrets
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

TODO = 'time:class:ToDo'
CONTEXT = 'notification:class:DocNotifyContext'
ALERT = 'notification:class:CommonInboxNotification'
TARGETS = ['tracker:class:Issue', 'contact:class:Person', 'contact:class:Organization']


def now():
    return int(time.time() * 1000)


def key(*parts):
    return hashlib.sha256(json.dumps(parts).encode()).hexdigest()[:24]


class Inbox:
    def __init__(self, config):
        self.config = config
        self.account = config['account']
        spaces = self.find('contact:class:PersonSpace', {'members': self.account})
        self.space, = [s for s in spaces if s['person'] == config['employee']]

    def request(self, method, suffix='', payload=None):
        url = 'http://127.0.0.1:8087/_transactor/api/v1/' + method + '/' + self.config['workspace'] + suffix
        request = Request(url, None if payload is None else json.dumps(payload).encode(),
                          {'Authorization': 'Bearer ' + self.config['token'], 'Content-Type': 'application/json'})
        with urlopen(request, timeout=10) as response:
            return json.load(response)

    def find(self, cls, query):
        return self.request('find-all', '?' + urlencode({'class': cls, 'query': json.dumps(query)}))['value']

    def create(self, cls, ident, fields):
        self.request('tx', payload=dict(_class='core:class:TxCreateDoc', _id=secrets.token_hex(12),
                     space='core:space:Tx', objectClass=cls, objectId=ident, objectSpace=self.space['_id'],
                     modifiedBy=self.config['social'], modifiedOn=now(), attributes=fields))
        if not self.find(cls, {'_id': ident}):
            raise RuntimeError('Creation failed: ' + cls)

    def deliver(self, row, alert_id):
        target = dict(objectId=row['attachedTo'], objectClass=row['attachedToClass'], user=self.account)
        objects = self.find(target['objectClass'], {'_id': target['objectId']})
        if not objects:
            return
        contexts = self.find(CONTEXT, target)
        if contexts:
            context_id = contexts[0]['_id']
        else:
            context_id = key('crm-context', self.account, target['objectId'])
            self.create(CONTEXT, context_id, dict(target, objectSpace=objects[0]['space'],
                        isPinned=False, hidden=False, lastUpdateTimestamp=now()))
        # Re-read after resolving permissions and context in case the due date or state changed.
        current = self.find(TODO, dict(self.query, _id=row['_id'], dueDate=row['dueDate']))
        if not current or self.find(ALERT, {'_id': alert_id}):
            return
        text = dict(type='text', text=current[0]['title'])
        markup = dict(type='doc', content=[dict(type='paragraph', content=[text])])
        self.create(ALERT, alert_id, dict(target, docNotifyContext=context_id, isViewed=False, archived=False,
                    header='calendar:string:Reminder', headerIcon='calendar:icon:Reminder',
                    headerObjectId=target['objectId'], headerObjectClass=target['objectClass'],
                    types=['calendar:ids:ReminderNotification'], messageHtml=json.dumps(markup, ensure_ascii=False)))
        logging.info('Delivered reminder %s', alert_id)

    @property
    def query(self):
        return dict(user=self.space['person'], collection='crmReminders', doneOn=None,
                    attachedToClass={'$in': TARGETS})

    def poll(self):
        due = self.find(TODO, dict(self.query, dueDate={'$gt': 0, '$lte': now()}))
        for start in range(0, len(due), 50):
            alerts = {key('crm', self.account, r['_id'], r['dueDate']): r for r in due[start:start+50]}
            for sent in self.find(ALERT, {'_id': {'$in': list(alerts)}}):
                alerts.pop(sent['_id'], None)
            for alert_id, row in alerts.items():
                try:
                    self.deliver(row, alert_id)
                except Exception:
                    logging.exception('Delivery failed for %s', alert_id)


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    config_path = Path(os.environ['CREDENTIALS_DIRECTORY']) / 'account.json'
    inbox = Inbox(json.loads(config_path.read_text()))
    while True:
        try:
            inbox.poll()
        except Exception:
            logging.exception('Reminder poll failed')
        time.sleep(15)
