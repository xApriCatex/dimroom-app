"""Upgrade run: Apple's last answer about Dimroom Plus must survive the update, in both copies the app keeps and reads.

    python3 check_plus.py <folder of databases before> <folder of databases after>
    python3 check_plus.py --selftest

The app writes the answer twice (src/lib/plus.native.ts, `copies`): in the diary's own database (table meta, key
plusUntil) and in dimroom-plus.db (table entitlement). At a launch it reads both and trusts the newer one, so a
right copy proves nothing about the other: an update that spoils either can lock a subscriber out, or give Plus away.
Only `until`, the end of the paid period, must stay; the time of asking moves with every check. The self-test judges
hand-made databases first, including ones that must fail (APP-CHECKLIST 43ad).
"""
import json
import sqlite3
import sys
import tempfile
from pathlib import Path

COPIES = (
    ('dimroom.db', 'meta', "select value from meta where key = 'plusUntil'"),
    ('dimroom-plus.db', 'entitlement', 'select value from entitlement where id = 1'),
)
NONE, DAMAGED = 'no answer', 'damaged'


def until(folder, name, table, sql):
    """The end of the paid period in one copy as text ('not subscribed' when there is none), NONE or DAMAGED."""
    path = Path(folder) / name
    if not path.is_file():
        return NONE
    con = sqlite3.connect('file:%s?mode=ro' % path, uri=True)
    try:
        if not con.execute("select 1 from sqlite_master where type = 'table' and name = ?", (table,)).fetchone():
            return NONE
        row = con.execute(sql).fetchone()
    finally:
        con.close()
    if row is None:
        return NONE
    try:
        end = json.loads(row[0])['until']
    except (ValueError, KeyError, TypeError):
        return DAMAGED
    return 'not subscribed' if end is None else str(end)


def compare(before, after):
    """Returns (problems, lines to print)."""
    problems, said, now = [], [], {}
    for copy in COPIES:
        where = '%s (%s)' % copy[:2]
        a, b = until(before, *copy), until(after, *copy)
        now[where] = b
        if a == NONE:
            said.append('Plus in %s: the old version had written no answer; now: %s' % (where, b))
        elif a != b:
            problems.append("Apple's answer about Plus in %s was '%s' before the update and is '%s' after it" % (where, a, b))
        else:
            said.append('Plus in %s: the same after the update: %s' % (where, b))
        if b == DAMAGED and a != DAMAGED:
            problems.append('%s cannot be read after the update' % where)
    answers = {b for b in now.values() if b != NONE}
    if len(answers) > 1:
        problems.append('the two copies disagree after the update: %s' % now)
    return problems, said


def selftest():
    paid, later = 1798761600000, 1801440000000

    def note(end, at=1):
        return json.dumps({'at': at, 'checkedAt': at, 'until': end})

    with tempfile.TemporaryDirectory() as d:
        def make(folder, meta, kept):
            f = Path(d) / folder
            f.mkdir()
            for name, table, value in (('dimroom.db', 'create table meta (key text primary key, value text)', meta),
                                       ('dimroom-plus.db', 'create table entitlement (id integer primary key, value text)', kept)):
                con = sqlite3.connect(f / name)
                con.execute(table)
                if value is not None:
                    con.execute('insert into meta values (?, ?)' if name == 'dimroom.db' else 'insert into entitlement values (?, ?)',
                                ('plusUntil' if name == 'dimroom.db' else 1, value))
                con.commit()
                con.close()
            return f

        before = make('before', note(paid), note(paid))
        free = make('free', note(None), note(None))
        one = make('one', note(paid), None)
        nothing = make('nothing', None, None)
        cases = [
            ('asked again, same answer', before, make('a', note(paid, 9), note(paid, 9)), True),
            ('never subscribed', free, make('b', note(None, 9), note(None, 9)), True),
            ('no answer yet', nothing, make('c', note(None), note(None)), True),
            ('the second copy is new', one, make('d', note(paid), note(paid)), True),
            ("the diary's copy changed", before, make('e', note(None, 9), note(paid)), False),
            ("the diary's copy gone", before, make('f', None, note(paid)), False),
            ("the diary's copy damaged", before, make('g', '{oops', note(paid)), False),
            ('the second copy changed', before, make('h', note(paid), note(later)), False),
            ('the second copy gone', before, make('i', note(paid), None), False),
            ('a new second copy that disagrees', one, make('j', note(paid), note(None, 9)), False),
            ('given away', free, make('k', note(paid, 9), note(paid, 9)), False),
        ]
        bad = [what for what, a, b, ok in cases if (not compare(a, b)[0]) != ok]
    if bad:
        print('check_plus.py selftest FAILED on: %s' % bad)
        return 1
    print('check_plus.py selftest: %d samples judged right' % len(cases))
    return 0


def main(argv):
    if argv[1:] == ['--selftest']:
        return selftest()
    problems, said = compare(argv[1], argv[2])
    for line in said:
        print(line)
    for p in problems:
        print('FAILED: %s' % p)
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
