#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""我的空间 · 统一后端（监听 8081）

合并原先的三个服务：
  * mylife 主服务（原 18082，Go 二进制）：/api/data、/api/txns、/api/notes、/api/health
  * wupin 我的物品（原 8080，Python）：items.db(SQLite) + uploads 照片
        /api/tree、/api/items、/api/nodes、/api/stats、/api/export.csv、/api/photo/*
  * proxy.py 增强层：/api/balance（资产与负债）、/api/note-folders、/api/note-media

前端：
  /app.js、/style.css、/（index.html，我的空间 SPA）
  /items → 我的物品页面（/root/wupin/index.html，注入「← 我的空间」返回链接）
"""
import base64
import binascii
import csv
import datetime
import hashlib
import hmac
import io
import json
import mimetypes
import os
import re
import socketserver
import sqlite3
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(os.path.dirname(BASE_DIR), 'data')
DB_JSON = os.path.join(DATA_DIR, 'db.json')
BALANCE_FILE = os.path.join(DATA_DIR, 'balance.json')
FOLDERS_FILE = os.path.join(DATA_DIR, 'note-folders.json')
MEDIA_DIR = os.path.join(DATA_DIR, 'note-media')

# 「我的物品」数据目录（items.db / uploads / auth.conf / index.html）
WUPIN_DIR = os.environ.get('WUPIN_DIR', '/root/wupin')
WUPIN_DB_PATH = os.path.join(WUPIN_DIR, 'items.db')
WUPIN_INDEX_PATH = os.path.join(WUPIN_DIR, 'index.html')
WUPIN_AUTH_FILE = os.path.join(WUPIN_DIR, 'auth.conf')
WUPIN_UPLOAD_DIR = os.path.join(WUPIN_DIR, 'uploads')

LISTEN_HOST = os.environ.get('MYLIFE_BIND', '0.0.0.0')
LISTEN_PORT = int(os.environ.get('MYLIFE_PORT', '8081'))

# 返回「我的空间」的链接及样式，注入到我的物品页面
WUPIN_BACK_LINK = ('<div class="top-actions"><a class="btn btn-quiet mylife-back" href="/" '
                   'title="返回我的空间" style="text-decoration:none">← <span class="mb-long">我的空间</span></a>')
WUPIN_BACK_STYLE = ('<style>.mylife-back{text-decoration:none}'
                    '@media (max-width:560px){.mylife-back{padding:0 9px}.mylife-back .mb-long{display:none}}'
                    '</style></head>')

MAX_MEDIA_SIZE = 20 * 1024 * 1024
IMAGE_TYPES = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/bmp': '.bmp',
    'image/avif': '.avif',
}
EXT_MIME = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.avif': 'image/avif',
}
MEDIA_NAME_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$')
NOTE_ID_RE = re.compile(r'^[A-Za-z0-9_-]{1,64}$')

_db_lock = threading.Lock()
_balance_lock = threading.Lock()
_folders_lock = threading.Lock()

# ---------- wupin（我的物品）常量 ----------
MAX_PHOTOS = 3
MAX_PHOTO_BYTES = 300 * 1024
WUPIN_RESIDENCES = ('上海家', '崇明家', '车', '工作办公室')
WUPIN_FIELDS = ('name', 'category', 'qty', 'unit', 'box_id', 'area_id', 'residence_id', 'price',
                'purchase_date', 'expire_date', 'note')
WUPIN_ITEM_SQL = """
SELECT i.id, i.name, i.category, i.qty, i.unit, i.box_id,
       i.area_id AS direct_area_id,
       i.residence_id AS direct_residence_id, i.price,
       i.purchase_date, i.expire_date, i.note, i.photos, i.created_at, i.updated_at,
       b.name AS box_name,
       COALESCE(a.id, da.id) AS area_id,
       COALESCE(a.name, da.name) AS area_name,
       COALESCE(i.residence_id, r.id, ra.id) AS residence_id,
       COALESCE(dr.name, r.name, ra.name) AS residence_name,
       dr.name AS direct_residence_name
FROM items i
LEFT JOIN boxes b       ON b.id = i.box_id
LEFT JOIN areas a       ON a.id = b.area_id
LEFT JOIN areas da      ON da.id = i.area_id
LEFT JOIN residences r  ON r.id = a.residence_id
LEFT JOIN residences ra ON ra.id = da.residence_id
LEFT JOIN residences dr ON dr.id = i.residence_id
"""
WUPIN_SCHEMA = """
CREATE TABLE IF NOT EXISTS residences (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS areas (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    residence_id INTEGER NOT NULL REFERENCES residences(id) ON DELETE CASCADE,
    name         TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS boxes (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    area_id  INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
    name     TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL,
    category      TEXT    NOT NULL DEFAULT '',
    qty           REAL    NOT NULL DEFAULT 1,
    unit          TEXT    NOT NULL DEFAULT '个',
    box_id        INTEGER REFERENCES boxes(id) ON DELETE SET NULL,
    area_id       INTEGER REFERENCES areas(id) ON DELETE SET NULL,
    residence_id  INTEGER REFERENCES residences(id) ON DELETE SET NULL,
    price         REAL    NOT NULL DEFAULT 0,
    purchase_date TEXT    NOT NULL DEFAULT '',
    expire_date   TEXT    NOT NULL DEFAULT '',
    note          TEXT    NOT NULL DEFAULT '',
    photos        TEXT    NOT NULL DEFAULT '[]',
    created_at    TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""
PHOTO_NAME_RE = re.compile(r'^i\d+_\d+_[0-9a-f]{8}\.jpg$')
JPEG_MAGIC = b'\xff\xd8\xff'


def _now_iso():
    t = datetime.datetime.now(datetime.timezone.utc)
    return t.strftime('%Y-%m-%dT%H:%M:%S.') + ('%03d' % (t.microsecond // 1000)) + 'Z'


def _today():
    return datetime.date.today().strftime('%Y-%m-%d')


def _gen_id():
    return binascii.hexlify(os.urandom(8)).decode('ascii')


def _as_int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return -1


def ensure_dir(path):
    try:
        os.makedirs(path, exist_ok=True)
    except OSError:
        pass


def sniff_image_type(head):
    if head[:8] == b'\x89PNG\r\n\x1a\n':
        return 'image/png'
    if head[:3] == b'\xff\xd8\xff':
        return 'image/jpeg'
    if head[:6] in (b'GIF87a', b'GIF89a'):
        return 'image/gif'
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return 'image/webp'
    if head[:2] == b'BM':
        return 'image/bmp'
    return ''


def is_wupin_api(path):
    """「我的物品」接口路径"""
    if path in ('/api/tree', '/api/stats', '/api/export.csv'):
        return True
    if path == '/api/items' or path.startswith('/api/items/'):
        return True
    if path == '/api/nodes' or path.startswith('/api/nodes/'):
        return True
    if path.startswith('/api/photo/'):
        return True
    return False


def inject_wupin_back_link(html_bytes):
    """在我的物品页面顶部操作区加一个「← 我的空间」返回链接"""
    try:
        text = html_bytes.decode('utf-8')
    except UnicodeDecodeError:
        return html_bytes
    if 'mylife-back' in text:
        return html_bytes
    if '<div class="top-actions">' in text:
        text = text.replace('<div class="top-actions">', WUPIN_BACK_LINK, 1)
    if '</head>' in text:
        text = text.replace('</head>', WUPIN_BACK_STYLE, 1)
    return text.encode('utf-8')


# ---------- JSON 文件存储 ----------

def load_db():
    try:
        with open(DB_JSON, 'r', encoding='utf-8') as f:
            data = json.load(f)
    except Exception:
        data = {}
    if not isinstance(data, dict):
        data = {}
    for k in ('items', 'txns', 'notes'):
        if not isinstance(data.get(k), list):
            data[k] = []
    return data


def save_db(data):
    tmp = DB_JSON + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, DB_JSON)


def load_folders():
    try:
        with open(FOLDERS_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        folders = data.get('folders')
        note_folders = data.get('noteFolders')
        return {
            'folders': folders if isinstance(folders, list) else [],
            'noteFolders': note_folders if isinstance(note_folders, dict) else {},
        }
    except Exception:
        return {'folders': [], 'noteFolders': {}}


def save_folders(data):
    tmp = FOLDERS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, FOLDERS_FILE)


def load_balance():
    try:
        with open(BALANCE_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
        assets = data.get('assets')
        liabilities = data.get('liabilities')
        return {
            'assets': assets if isinstance(assets, list) else [],
            'liabilities': liabilities if isinstance(liabilities, list) else [],
        }
    except Exception:
        return {'assets': [], 'liabilities': []}


def save_balance(data):
    tmp = BALANCE_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, BALANCE_FILE)


# ---------- wupin（我的物品）SQLite / 照片 ----------

def wupin_db():
    conn = sqlite3.connect(WUPIN_DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    return conn


def photo_path(name):
    """仅接受本系统生成的文件名，杜绝路径穿越"""
    if not PHOTO_NAME_RE.match(name or ''):
        raise ValueError('非法图片名')
    return os.path.join(WUPIN_UPLOAD_DIR, name)


def decode_photo(data_url):
    """把 data:image/jpeg;base64,... 解成 JPEG 字节，带魔数与大小校验"""
    if not isinstance(data_url, str) or ',' not in data_url:
        raise ValueError('图片数据格式错误')
    head, b64 = data_url.split(',', 1)
    if 'base64' not in head or not b64:
        raise ValueError('图片数据格式错误')
    try:
        raw = base64.b64decode(b64, validate=True)
    except Exception:
        raise ValueError('图片 base64 解码失败')
    if not raw.startswith(JPEG_MAGIC):
        raise ValueError('仅接受 JPEG 图片')
    if len(raw) > MAX_PHOTO_BYTES:
        raise ValueError('图片超过 %dKB，请压缩后再传' % (MAX_PHOTO_BYTES // 1024))
    return raw


def save_photos(item_id, photos):
    """处理 photos 数组：新图(dict带data)解码写盘，旧图(str文件名)原样保留。"""
    if photos is None:
        photos = []
    if not isinstance(photos, list):
        raise ValueError('photos 必须是数组')
    if len(photos) > MAX_PHOTOS:
        raise ValueError('最多 %d 张图片' % MAX_PHOTOS)
    os.makedirs(WUPIN_UPLOAD_DIR, exist_ok=True)
    result, written = [], []
    try:
        for seq, p in enumerate(photos, 1):
            if isinstance(p, str):
                photo_path(p)
                result.append(p)
                continue
            if not isinstance(p, dict) or 'data' not in p:
                raise ValueError('图片项格式错误')
            raw = decode_photo(p['data'])
            digest = hashlib.sha256(raw).hexdigest()[:8]
            name = 'i%d_%d_%s.jpg' % (item_id, seq, digest)
            with open(os.path.join(WUPIN_UPLOAD_DIR, name), 'wb') as f:
                f.write(raw)
            written.append(name)
            result.append(name)
    except Exception:
        for n in written:
            try:
                os.remove(os.path.join(WUPIN_UPLOAD_DIR, n))
            except OSError:
                pass
        raise
    return result


def delete_photos(names):
    for n in names or []:
        try:
            os.remove(photo_path(n))
        except (ValueError, OSError):
            pass


def _wupin_seeded(conn):
    return conn.execute(
        "SELECT 1 FROM meta WHERE key='residences_seeded'").fetchone() is not None


def _wupin_ensure_residences(conn):
    if _wupin_seeded(conn):
        return
    names = [r[0] for r in conn.execute('SELECT name FROM residences')]
    if '我的住所' in names and '上海家' not in names:
        conn.execute('UPDATE residences SET name=? WHERE name=?', ('上海家', '我的住所'))
        names = ['上海家' if n == '我的住所' else n for n in names]
    for name in WUPIN_RESIDENCES:
        if name not in names:
            conn.execute('INSERT INTO residences (name) VALUES (?)', (name,))
    conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('residences_seeded','1')")


def wupin_init_db():
    with wupin_db() as conn:
        old_cols = [r[1] for r in conn.execute('PRAGMA table_info(items)')]
        legacy = bool(old_cols) and 'box_id' not in old_cols
        conn.executescript(WUPIN_SCHEMA)
        if legacy:
            conn.execute('ALTER TABLE items ADD COLUMN box_id INTEGER '
                         'REFERENCES boxes(id) ON DELETE SET NULL')
            locs = [r[0] for r in conn.execute(
                "SELECT DISTINCT location FROM items WHERE TRIM(location) <> ''")]
            rid = conn.execute('INSERT INTO residences (name) VALUES (?)',
                               ('我的住所',)).lastrowid
            aid = conn.execute('INSERT INTO areas (residence_id, name) VALUES (?,?)',
                               (rid, '默认区域')).lastrowid
            for loc in locs:
                bid = conn.execute('INSERT INTO boxes (area_id, name) VALUES (?,?)',
                                   (aid, loc)).lastrowid
                conn.execute('UPDATE items SET box_id=? WHERE TRIM(location)=?', (bid, loc))
            conn.execute('ALTER TABLE items DROP COLUMN location')
        cols = [r[1] for r in conn.execute('PRAGMA table_info(items)')]
        if 'residence_id' not in cols:
            conn.execute('ALTER TABLE items ADD COLUMN residence_id INTEGER '
                         'REFERENCES residences(id) ON DELETE SET NULL')
        if 'area_id' not in cols:
            conn.execute('ALTER TABLE items ADD COLUMN area_id INTEGER '
                         'REFERENCES areas(id) ON DELETE SET NULL')
        if 'photos' not in cols:
            conn.execute("ALTER TABLE items ADD COLUMN photos TEXT NOT NULL DEFAULT '[]'")
        if not _wupin_seeded(conn):
            if conn.execute('SELECT COUNT(*) FROM residences').fetchone()[0] == 0:
                rid = conn.execute('INSERT INTO residences (name) VALUES (?)',
                                   ('上海家',)).lastrowid
                aid = conn.execute('INSERT INTO areas (residence_id, name) VALUES (?,?)',
                                   (rid, '客厅')).lastrowid
                conn.execute('INSERT INTO boxes (area_id, name) VALUES (?,?)',
                             (aid, '收纳箱 1'))
            _wupin_ensure_residences(conn)


def wupin_clean(payload):
    """把请求体规范成可入库的字段字典"""
    data = {}
    for f in WUPIN_FIELDS:
        v = payload.get(f, '')
        if f in ('box_id', 'area_id', 'residence_id'):
            try:
                data[f] = int(v) if str(v).strip() not in ('', 'None', 'null') else None
            except (TypeError, ValueError):
                data[f] = None
        elif f in ('qty', 'price'):
            try:
                data[f] = float(v) if str(v).strip() != '' else 0
            except (TypeError, ValueError):
                data[f] = 0
        else:
            data[f] = str(v if v is not None else '').strip()
    if not data['name']:
        raise ValueError('名称不能为空')
    if not data['unit']:
        data['unit'] = '个'
    return data


def wupin_stats(conn):
    row = conn.execute(
        'SELECT COUNT(*) c, IFNULL(SUM(qty),0) q, IFNULL(SUM(qty*price),0) v FROM items'
    ).fetchone()
    expiring = conn.execute(
        "SELECT COUNT(*) FROM items WHERE expire_date <> '' "
        "AND date(expire_date) BETWEEN date('now','localtime') AND date('now','localtime','+30 day')"
    ).fetchone()[0]
    unassigned = conn.execute(
        'SELECT COUNT(*) FROM items WHERE box_id IS NULL AND area_id IS NULL '
        'AND residence_id IS NULL').fetchone()[0]
    cats = [r[0] for r in conn.execute(
        "SELECT DISTINCT category FROM items WHERE category <> '' ORDER BY category"
    )]
    by_res = {}
    for r in conn.execute(
        'SELECT COALESCE(i.residence_id, a3.residence_id, ra.id) AS rid, COUNT(*) c '
        'FROM items i '
        'LEFT JOIN boxes b ON b.id=i.box_id '
        'LEFT JOIN areas a3 ON a3.id=b.area_id '
        'LEFT JOIN areas da ON da.id=i.area_id '
        'LEFT JOIN residences ra ON ra.id=da.residence_id GROUP BY rid'
    ):
        by_res[r['rid']] = r['c']
    with_photos = conn.execute(
        "SELECT COUNT(*) FROM items WHERE photos <> '[]' AND photos <> ''").fetchone()[0]
    return {
        'count': row['c'],
        'total_qty': row['q'],
        'total_value': round(row['v'], 2),
        'expiring': expiring,
        'unassigned': unassigned,
        'categories': cats,
        'by_residence': by_res,
        'with_photos': with_photos,
    }


def wupin_tree(conn):
    """住所 → 区域 → 储物箱 的树，含物品数量"""
    counts = {r['box_id']: r['c'] for r in conn.execute(
        'SELECT box_id, COUNT(*) c FROM items WHERE box_id IS NOT NULL GROUP BY box_id')}
    area_counts = {r['area_id']: r['c'] for r in conn.execute(
        'SELECT area_id, COUNT(*) c FROM items WHERE area_id IS NOT NULL GROUP BY area_id')}
    out = []
    for r in conn.execute('SELECT id, name FROM residences ORDER BY id'):
        res = {'id': r['id'], 'name': r['name'], 'areas': []}
        for a in conn.execute('SELECT id, name FROM areas WHERE residence_id=? ORDER BY id',
                              (r['id'],)):
            area = {'id': a['id'], 'name': a['name'], 'boxes': [],
                    'count': area_counts.get(a['id'], 0)}
            for b in conn.execute('SELECT id, name FROM boxes WHERE area_id=? ORDER BY id',
                                  (a['id'],)):
                area['boxes'].append({'id': b['id'], 'name': b['name'],
                                      'count': counts.get(b['id'], 0)})
            res['areas'].append(area)
        out.append(res)
    return out


# ---------- wupin 鉴权 ----------

def load_wupin_auth():
    user = os.environ.get('WUPIN_USER', '')
    sha = os.environ.get('WUPIN_PASS_SHA256', '').lower()
    try:
        with open(WUPIN_AUTH_FILE, 'r', encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith('#') or '=' not in line:
                    continue
                k, v = line.split('=', 1)
                k, v = k.strip().lower(), v.strip()
                if k == 'user':
                    user = v
                elif k in ('pass_sha256', 'sha256'):
                    sha = v.lower()
    except OSError:
        pass
    return (user, sha) if user and sha else ('', '')


WUPIN_AUTH_USER, WUPIN_AUTH_SHA = load_wupin_auth()


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    server_version = 'mylife/2.0'

    def log_message(self, fmt, *args):
        # 保持安静，避免刷日志
        pass

    # ---------- helpers ----------
    def _path(self):
        return urllib.parse.urlsplit(self.path).path

    def _read_body(self):
        try:
            length = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return b''
        if length > MAX_MEDIA_SIZE + 1024 * 1024:
            return None
        return self.rfile.read(length)

    def _write(self, data):
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send(self, code, body, ctype='application/json; charset=utf-8', extra=None, cache='no-store'):
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self._write(body)

    def _send_json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self._send(code, data, 'application/json; charset=utf-8')

    def _send_bytes(self, code, data, ctype, cache='no-cache'):
        self._send(code, data, ctype, cache=cache)

    def _send_static(self, path, ctype):
        try:
            with open(path, 'rb') as f:
                data = f.read()
        except OSError:
            self._send_json(404, {'error': '文件不存在'})
            return
        self._send_bytes(200, data, ctype, 'no-cache')

    @staticmethod
    def _json_payload(body):
        """解析 JSON 请求体；空体当 {}；非法返回 None"""
        try:
            if not body:
                return {}
            payload = json.loads(body.decode('utf-8'))
            return payload if isinstance(payload, dict) else None
        except Exception:
            return None

    # ---------- mylife 数据（账本 txns / 笔记 notes） ----------
    def _handle_mylife(self, method, path, body):
        if method == 'GET' and path == '/api/health':
            self._send_json(200, {'app': 'mylife', 'ok': True})
            return True
        if method == 'GET' and path == '/api/data':
            with _db_lock:
                data = load_db()
            self._send_json(200, data)
            return True

        if method == 'POST' and path == '/api/txns':
            payload = self._json_payload(body)
            if payload is None:
                self._send_json(400, {'error': '请求格式错误'})
                return True
            fields, err = self._txn_fields(payload)
            if err:
                self._send_json(400, {'error': err})
                return True
            item = {'id': _gen_id()}
            item.update(fields)
            item['createdAt'] = _now_iso()
            with _db_lock:
                data = load_db()
                data['txns'].append(item)
                save_db(data)
            self._send_json(201, item)
            return True

        m = re.match(r'^/api/txns/([^/]+)$', path)
        if m:
            tid = urllib.parse.unquote(m.group(1))
            if method == 'PUT':
                payload = self._json_payload(body)
                if payload is None:
                    self._send_json(400, {'error': '请求格式错误'})
                    return True
                fields, err = self._txn_fields(payload)
                if err:
                    self._send_json(400, {'error': err})
                    return True
                with _db_lock:
                    data = load_db()
                    target = None
                    for it in data['txns']:
                        if it.get('id') == tid:
                            target = it
                            break
                    if not target:
                        self._send_json(404, {'error': '记录不存在'})
                        return True
                    target.update(fields)
                    save_db(data)
                self._send_json(200, target)
                return True
            if method == 'DELETE':
                with _db_lock:
                    data = load_db()
                    before = len(data['txns'])
                    data['txns'] = [it for it in data['txns'] if it.get('id') != tid]
                    if len(data['txns']) == before:
                        self._send_json(404, {'error': '记录不存在'})
                        return True
                    save_db(data)
                self._send_json(200, {'ok': True})
                return True

        if method == 'POST' and path == '/api/notes':
            payload = self._json_payload(body)
            if payload is None:
                self._send_json(400, {'error': '请求格式错误'})
                return True
            fields, err = self._note_fields(payload)
            if err:
                self._send_json(400, {'error': err})
                return True
            now = _now_iso()
            item = {'id': _gen_id()}
            item.update(fields)
            item['createdAt'] = now
            item['updatedAt'] = now
            with _db_lock:
                data = load_db()
                data['notes'].append(item)
                save_db(data)
            self._send_json(201, item)
            return True

        m = re.match(r'^/api/notes/([^/]+)$', path)
        if m:
            nid = urllib.parse.unquote(m.group(1))
            if method == 'PUT':
                payload = self._json_payload(body)
                if payload is None:
                    self._send_json(400, {'error': '请求格式错误'})
                    return True
                fields, err = self._note_fields(payload)
                if err:
                    self._send_json(400, {'error': err})
                    return True
                with _db_lock:
                    data = load_db()
                    target = None
                    for it in data['notes']:
                        if it.get('id') == nid:
                            target = it
                            break
                    if not target:
                        self._send_json(404, {'error': '笔记不存在'})
                        return True
                    target.update(fields)
                    target['updatedAt'] = _now_iso()
                    save_db(data)
                self._send_json(200, target)
                return True
            if method == 'DELETE':
                with _db_lock:
                    data = load_db()
                    before = len(data['notes'])
                    data['notes'] = [it for it in data['notes'] if it.get('id') != nid]
                    if len(data['notes']) == before:
                        self._send_json(404, {'error': '笔记不存在'})
                        return True
                    save_db(data)
                # 同步清理它的文件夹归属
                with _folders_lock:
                    fd = load_folders()
                    if nid in fd['noteFolders']:
                        fd['noteFolders'].pop(nid, None)
                        save_folders(fd)
                self._send_json(200, {'ok': True})
                return True

        return False

    @staticmethod
    def _txn_fields(payload):
        if not isinstance(payload, dict):
            return None, '请求格式错误'
        try:
            amount = float(payload.get('amount'))
        except (TypeError, ValueError):
            return None, '请填写正确的金额'
        if amount != amount or amount <= 0 or amount == float('inf'):
            return None, '请填写正确的金额'
        t = payload.get('type')
        t = t if t in ('expense', 'income') else 'expense'
        category = str(payload.get('category') or '').strip() or '其他'
        account = str(payload.get('account') or '').strip() or '其他'
        date = str(payload.get('date') or '').strip() or _today()
        note = str(payload.get('note') or '').strip()
        return {'type': t, 'amount': amount, 'category': category,
                'account': account, 'date': date, 'note': note}, None

    @staticmethod
    def _note_fields(payload):
        if not isinstance(payload, dict):
            return None, '请求格式错误'
        title = str(payload.get('title') or '').strip() or '无标题笔记'
        content = payload.get('content')
        content = content if isinstance(content, str) else ''
        tags = payload.get('tags')
        if isinstance(tags, list):
            tags = [str(x).strip() for x in tags if str(x).strip()]
        else:
            tags = []
        pinned = bool(payload.get('pinned'))
        return {'title': title, 'content': content, 'tags': tags, 'pinned': pinned}, None

    # ---------- folders ----------
    def _handle_folders(self, method, path, body):
        if method == 'GET' and path == '/api/note-folders':
            with _folders_lock:
                data = load_folders()
            self._send_json(200, data)
            return

        if method == 'POST' and path == '/api/note-folders':
            payload = self._json_payload(body)
            if payload is None:
                self._send_json(400, {'error': '请求格式错误'})
                return
            name = str(payload.get('name') or '').strip()
            if not name:
                self._send_json(400, {'error': '请填写文件夹名称'})
                return
            if len(name) > 30:
                self._send_json(400, {'error': '文件夹名称最多 30 个字'})
                return
            with _folders_lock:
                data = load_folders()
                if any(f.get('name') == name for f in data['folders']):
                    self._send_json(409, {'error': '已存在同名文件夹'})
                    return
                fid = 'f' + binascii.hexlify(os.urandom(4)).decode('ascii')
                folder = {'id': fid, 'name': name}
                data['folders'].append(folder)
                save_folders(data)
            self._send_json(201, folder)
            return

        m = re.match(r'^/api/note-folders/note/([^/]+)$', path)
        if m and method == 'PUT':
            note_id = urllib.parse.unquote(m.group(1))
            if not NOTE_ID_RE.match(note_id):
                self._send_json(400, {'error': '笔记 ID 无效'})
                return
            payload = self._json_payload(body)
            if payload is None:
                self._send_json(400, {'error': '请求格式错误'})
                return
            folder_id = str(payload.get('folderId') or '')
            with _folders_lock:
                data = load_folders()
                if folder_id:
                    if not any(f.get('id') == folder_id for f in data['folders']):
                        self._send_json(404, {'error': '文件夹不存在'})
                        return
                    data['noteFolders'][note_id] = folder_id
                else:
                    data['noteFolders'].pop(note_id, None)
                save_folders(data)
            self._send_json(200, {'ok': True, 'noteId': note_id, 'folderId': folder_id})
            return

        m = re.match(r'^/api/note-folders/([^/]+)$', path)
        if m and method == 'PUT':
            fid = urllib.parse.unquote(m.group(1))
            payload = self._json_payload(body)
            if payload is None:
                self._send_json(400, {'error': '请求格式错误'})
                return
            name = str(payload.get('name') or '').strip()
            if not name:
                self._send_json(400, {'error': '请填写文件夹名称'})
                return
            if len(name) > 30:
                self._send_json(400, {'error': '文件夹名称最多 30 个字'})
                return
            with _folders_lock:
                data = load_folders()
                target = None
                for f in data['folders']:
                    if f.get('id') == fid:
                        target = f
                        break
                if not target:
                    self._send_json(404, {'error': '文件夹不存在'})
                    return
                if any(f.get('name') == name and f.get('id') != fid for f in data['folders']):
                    self._send_json(409, {'error': '已存在同名文件夹'})
                    return
                target['name'] = name
                save_folders(data)
            self._send_json(200, target)
            return

        if m and method == 'DELETE':
            fid = urllib.parse.unquote(m.group(1))
            with _folders_lock:
                data = load_folders()
                if not any(f.get('id') == fid for f in data['folders']):
                    self._send_json(404, {'error': '文件夹不存在'})
                    return
                data['folders'] = [f for f in data['folders'] if f.get('id') != fid]
                data['noteFolders'] = {k: v for k, v in data['noteFolders'].items() if v != fid}
                save_folders(data)
            self._send_json(200, {'ok': True})
            return

        self._send_json(405, {'error': '不支持的请求'})

    # ---------- balance (资产 / 负债) ----------
    def _handle_balance(self, method, path, body):
        if method == 'GET' and path == '/api/balance':
            with _balance_lock:
                data = load_balance()
            self._send_json(200, data)
            return

        m = re.match(r'^/api/balance/(assets|liabilities)(?:/([^/]+))?$', path)
        if not m:
            self._send_json(404, {'error': '接口不存在'})
            return
        kind = m.group(1)
        item_id = urllib.parse.unquote(m.group(2)) if m.group(2) else None

        if method == 'POST' and item_id is None:
            payload = self._json_payload(body)
            if payload is None:
                self._send_json(400, {'error': '请求格式错误'})
                return
            fields, err = self._balance_fields(payload)
            if err:
                self._send_json(400, {'error': err})
                return
            now = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
            item = dict(fields)
            item['id'] = binascii.hexlify(os.urandom(6)).decode('ascii')
            item['createdAt'] = now
            item['updatedAt'] = now
            with _balance_lock:
                data = load_balance()
                data[kind].append(item)
                save_balance(data)
            self._send_json(201, item)
            return

        if method == 'PUT' and item_id:
            payload = self._json_payload(body)
            if payload is None:
                self._send_json(400, {'error': '请求格式错误'})
                return
            fields, err = self._balance_fields(payload)
            if err:
                self._send_json(400, {'error': err})
                return
            with _balance_lock:
                data = load_balance()
                target = None
                for it in data[kind]:
                    if it.get('id') == item_id:
                        target = it
                        break
                if not target:
                    self._send_json(404, {'error': '记录不存在'})
                    return
                target.update(fields)
                target['updatedAt'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
                save_balance(data)
            self._send_json(200, target)
            return

        if method == 'DELETE' and item_id:
            with _balance_lock:
                data = load_balance()
                before = len(data[kind])
                data[kind] = [it for it in data[kind] if it.get('id') != item_id]
                if len(data[kind]) == before:
                    self._send_json(404, {'error': '记录不存在'})
                    return
                save_balance(data)
            self._send_json(200, {'ok': True})
            return

        self._send_json(405, {'error': '不支持的请求'})

    @staticmethod
    def _balance_fields(payload):
        if not isinstance(payload, dict):
            return None, '请求格式错误'
        name = str(payload.get('name') or '').strip()
        if not name:
            return None, '请填写名称'
        if len(name) > 60:
            return None, '名称最多 60 个字'
        try:
            amount = float(payload.get('amount'))
        except (TypeError, ValueError):
            return None, '请填写正确的金额'
        if amount != amount or amount < 0 or amount == float('inf'):
            return None, '请填写正确的金额'
        source = str(payload.get('source') or '').strip()
        if len(source) > 40:
            return None, '来源最多 40 个字'
        note = str(payload.get('note') or '').strip()
        if len(note) > 120:
            return None, '备注最多 120 个字'
        excluded = bool(payload.get('excluded'))
        return {'name': name, 'amount': round(amount, 2), 'source': source, 'note': note,
                'excluded': excluded}, None

    # ---------- note media ----------
    def _handle_media_upload(self, body):
        if body is None or len(body) > MAX_MEDIA_SIZE:
            self._send_json(413, {'error': '图片太大了（最大 20MB）'})
            return
        if not body:
            self._send_json(400, {'error': '没有收到图片内容'})
            return
        ctype = (self.headers.get('Content-Type') or '').split(';')[0].strip().lower()
        if ctype not in IMAGE_TYPES:
            sniffed = sniff_image_type(body[:16])
            if sniffed:
                ctype = sniffed
            else:
                self._send_json(400, {'error': '仅支持常见的图片格式（PNG/JPG/GIF/WebP 等）'})
                return
        ext = IMAGE_TYPES[ctype]
        name = time.strftime('%Y%m%d-%H%M%S') + '-' + binascii.hexlify(os.urandom(4)).decode('ascii') + ext
        try:
            ensure_dir(MEDIA_DIR)
            with open(os.path.join(MEDIA_DIR, name), 'wb') as f:
                f.write(body)
        except OSError:
            self._send_json(500, {'error': '保存图片失败'})
            return
        self._send_json(201, {'url': '/note-media/' + name, 'type': ctype, 'size': len(body)})

    def _handle_media_get(self, path):
        name = urllib.parse.unquote(path[len('/note-media/'):])
        if not MEDIA_NAME_RE.match(name):
            self._send_json(404, {'error': '文件不存在'})
            return
        full = os.path.join(MEDIA_DIR, name)
        if not os.path.isfile(full):
            self._send_json(404, {'error': '文件不存在'})
            return
        ext = os.path.splitext(name)[1].lower()
        ctype = EXT_MIME.get(ext) or mimetypes.guess_type(name)[0] or 'application/octet-stream'
        try:
            with open(full, 'rb') as f:
                data = f.read()
        except OSError:
            self._send_json(404, {'error': '文件不存在'})
            return
        self._send_bytes(200, data, ctype, 'public, max-age=31536000, immutable')

    # ---------- wupin 鉴权（经 Cloudflare 隧道必须 Basic Auth；局域网免登录） ----------
    def _wupin_authed(self):
        hdr = self.headers.get('Authorization', '')
        if not hdr.startswith('Basic '):
            return False
        try:
            raw = base64.b64decode(hdr[6:].strip()).decode('utf-8')
            user, pwd = raw.split(':', 1)
        except Exception:
            return False
        if user != WUPIN_AUTH_USER:
            return False
        return hmac.compare_digest(hashlib.sha256(pwd.encode()).hexdigest(), WUPIN_AUTH_SHA)

    def _wupin_guard(self):
        if not WUPIN_AUTH_USER or self._wupin_authed():
            return True
        if not self.headers.get('CF-Connecting-IP'):
            return True
        self._send(401, '需要登录', 'text/plain; charset=utf-8',
                   {'WWW-Authenticate': 'Basic realm="wupin", charset="UTF-8"'})
        return False

    # ---------- wupin 我的物品接口（从原 app.py 移植） ----------
    def _wupin_err(self, msg, code=400):
        self._send_json(code, {'ok': False, 'error': msg})

    def _wupin_body(self, body):
        if not body:
            return {}
        try:
            return json.loads(body.decode('utf-8'))
        except Exception:
            raise ValueError('请求体不是合法 JSON')

    def _handle_wupin(self, method, path, query, body):
        if method == 'GET' and path == '/api/items':
            q = urllib.parse.parse_qs(query)
            sql, where, args = WUPIN_ITEM_SQL, [], []
            if q.get('q'):
                kw = '%' + q['q'][0] + '%'
                where.append('(i.name LIKE ? OR i.note LIKE ?)')
                args += [kw] * 2
            if q.get('box_id'):
                where.append('i.box_id = ?')
                args.append(_as_int(q['box_id'][0]))
            if q.get('area_id'):
                where.append('COALESCE(a.id, da.id) = ?')
                args.append(_as_int(q['area_id'][0]))
            if q.get('residence_id'):
                where.append('COALESCE(i.residence_id, r.id, ra.id) = ?')
                args.append(_as_int(q['residence_id'][0]))
            if where:
                sql += ' WHERE ' + ' AND '.join(where)
            sql += ' ORDER BY i.id DESC'
            with wupin_db() as conn:
                rows = [dict(r) for r in conn.execute(sql, args)]
            self._send_json(200, {'ok': True, 'items': rows})
            return

        if method == 'GET' and path == '/api/tree':
            with wupin_db() as conn:
                self._send_json(200, {'ok': True, 'tree': wupin_tree(conn)})
            return

        if method == 'GET' and path == '/api/stats':
            with wupin_db() as conn:
                self._send_json(200, {'ok': True, 'stats': wupin_stats(conn)})
            return

        if method == 'GET' and path == '/api/export.csv':
            with wupin_db() as conn:
                rows = conn.execute(WUPIN_ITEM_SQL + ' ORDER BY i.id').fetchall()
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(['ID', '名称', '分类', '数量', '单位', '住所', '直接标注住所',
                        '区域', '储物箱', '单价', '购买日期', '到期日期', '备注', '创建时间'])
            for r in rows:
                w.writerow([r['id'], r['name'], r['category'], r['qty'], r['unit'],
                            r['residence_name'] or '', r['direct_residence_name'] or '',
                            r['area_name'] or '', r['box_name'] or '', r['price'],
                            r['purchase_date'], r['expire_date'], r['note'], r['created_at']])
            data = '\ufeff' + buf.getvalue()
            self._send(200, data, 'text/csv; charset=utf-8',
                       {'Content-Disposition': 'attachment; filename=items.csv'})
            return

        if method == 'GET' and path.startswith('/api/photo/'):
            name = path[len('/api/photo/'):]
            try:
                with open(photo_path(name), 'rb') as f:
                    self._send(200, f.read(), 'image/jpeg', {'Cache-Control': 'public, max-age=86400'})
            except ValueError:
                self._wupin_err('非法图片名', 400)
            except OSError:
                self._wupin_err('图片不存在', 404)
            return

        if method == 'POST' and path == '/api/items':
            try:
                payload = self._wupin_body(body)
                data = wupin_clean(payload)
                photos_in = payload.get('photos')
                cols = ','.join(WUPIN_FIELDS)
                ph = ','.join('?' * len(WUPIN_FIELDS))
                with wupin_db() as conn:
                    new_id = conn.execute(
                        'INSERT INTO items (%s) VALUES (%s)' % (cols, ph),
                        [data[f] for f in WUPIN_FIELDS]).lastrowid
                    try:
                        names = save_photos(new_id, photos_in)
                    except ValueError:
                        conn.execute('DELETE FROM items WHERE id=?', (new_id,))
                        raise
                    conn.execute('UPDATE items SET photos=? WHERE id=?',
                                 (json.dumps(names, ensure_ascii=False), new_id))
                    row = dict(conn.execute(WUPIN_ITEM_SQL + ' WHERE i.id=?', (new_id,)).fetchone())
                self._send_json(201, {'ok': True, 'item': row})
            except ValueError as e:
                self._wupin_err(str(e))
            return

        if method == 'POST' and path == '/api/nodes':
            try:
                data = self._wupin_body(body)
            except ValueError as e:
                self._wupin_err(str(e))
                return
            kind = data.get('type')
            name = str(data.get('name') or '').strip()
            if not name:
                self._wupin_err('名称不能为空')
                return
            parent = data.get('parent_id')
            with wupin_db() as conn:
                if kind == 'residence':
                    nid = conn.execute('INSERT INTO residences (name) VALUES (?)', (name,)).lastrowid
                elif kind == 'area':
                    if not parent or not conn.execute(
                            'SELECT 1 FROM residences WHERE id=?', (parent,)).fetchone():
                        self._wupin_err('上级住所不存在')
                        return
                    nid = conn.execute('INSERT INTO areas (residence_id, name) VALUES (?,?)',
                                       (parent, name)).lastrowid
                elif kind == 'box':
                    if not parent or not conn.execute(
                            'SELECT 1 FROM areas WHERE id=?', (parent,)).fetchone():
                        self._wupin_err('上级区域不存在')
                        return
                    nid = conn.execute('INSERT INTO boxes (area_id, name) VALUES (?,?)',
                                       (parent, name)).lastrowid
                else:
                    self._wupin_err('type 只能是 residence / area / box')
                    return
            self._send_json(201, {'ok': True, 'id': nid, 'type': kind, 'name': name})
            return

        m = re.match(r'^/api/items/(\d+)/delta$', path)
        if method == 'POST' and m:
            try:
                iid = int(m.group(1))
                delta = float(self._wupin_body(body).get('delta', 0))
                with wupin_db() as conn:
                    conn.execute(
                        "UPDATE items SET qty = MAX(0, qty + ?), "
                        "updated_at = datetime('now','localtime') WHERE id=?",
                        (delta, iid))
                    row = conn.execute(WUPIN_ITEM_SQL + ' WHERE i.id=?', (iid,)).fetchone()
                if row is None:
                    self._wupin_err('记录不存在', 404)
                    return
                self._send_json(200, {'ok': True, 'item': dict(row)})
            except ValueError as e:
                self._wupin_err(str(e))
            return

        m_node = re.match(r'^/api/nodes/(residence|area|box)/(\d+)$', path)
        if method == 'PUT' and m_node:
            try:
                kind, nid = m_node.group(1), int(m_node.group(2))
                name = str(self._wupin_body(body).get('name') or '').strip()
                if not name:
                    self._wupin_err('名称不能为空')
                    return
                table = {'residence': 'residences', 'area': 'areas', 'box': 'boxes'}[kind]
                with wupin_db() as conn:
                    cur = conn.execute('UPDATE %s SET name=? WHERE id=?' % table, (name, nid))
                    if cur.rowcount == 0:
                        self._wupin_err('节点不存在', 404)
                        return
                self._send_json(200, {'ok': True, 'id': nid, 'type': kind, 'name': name})
            except ValueError as e:
                self._wupin_err(str(e))
            return

        m = re.match(r'^/api/items/(\d+)$', path)
        if method == 'PUT' and m:
            try:
                iid = int(m.group(1))
                payload = self._wupin_body(body)
                data = wupin_clean(payload)
                sets = ','.join('%s=?' % f for f in WUPIN_FIELDS)
                args = [data[f] for f in WUPIN_FIELDS] + [iid]
                with wupin_db() as conn:
                    old = conn.execute('SELECT photos FROM items WHERE id=?', (iid,)).fetchone()
                    if old is None:
                        self._wupin_err('记录不存在', 404)
                        return
                    old_names = json.loads(old['photos'] or '[]')
                    if 'photos' in payload:
                        new_names = save_photos(iid, payload.get('photos'))
                    else:
                        new_names = old_names
                    conn.execute(
                        "UPDATE items SET %s, photos=?, updated_at = datetime('now','localtime') WHERE id=?" % sets,
                        args[:-1] + [json.dumps(new_names, ensure_ascii=False), iid])
                    gone = [n for n in old_names if n not in new_names]
                    row = dict(conn.execute(WUPIN_ITEM_SQL + ' WHERE i.id=?', (iid,)).fetchone())
                delete_photos(gone)
                self._send_json(200, {'ok': True, 'item': row})
            except ValueError as e:
                self._wupin_err(str(e))
            return

        m_item = re.match(r'^/api/items/(\d+)$', path)
        if method == 'DELETE' and m_item:
            iid = int(m_item.group(1))
            with wupin_db() as conn:
                row = conn.execute('SELECT photos FROM items WHERE id=?', (iid,)).fetchone()
                names = json.loads(row['photos'] or '[]') if row else []
                cur = conn.execute('DELETE FROM items WHERE id=?', (iid,))
            delete_photos(names)
            self._send_json(200, {'ok': True, 'deleted': cur.rowcount})
            return

        if method == 'DELETE' and m_node:
            table = {'residence': 'residences', 'area': 'areas', 'box': 'boxes'}[m_node.group(1)]
            with wupin_db() as conn:
                cur = conn.execute('DELETE FROM %s WHERE id=?' % table, (int(m_node.group(2)),))
            self._send_json(200, {'ok': True, 'deleted': cur.rowcount})
            return

        self._wupin_err('not found', 404)

    # ---------- 页面 ----------
    def _serve_wupin_page(self):
        """GET /items：返回「我的物品」页面（注入返回我的空间的链接）"""
        try:
            with open(WUPIN_INDEX_PATH, 'rb') as f:
                data = f.read()
        except OSError:
            self._send_json(500, {'error': '我的物品页面缺失'})
            return
        data = inject_wupin_back_link(data)
        self._send_bytes(200, data, 'text/html; charset=utf-8', 'no-store')

    # ---------- dispatch ----------
    def _dispatch(self):
        method = self.command
        path = self._path()
        query = urllib.parse.urlsplit(self.path).query
        body = None
        if method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            body = self._read_body()
            if body is None:
                self.close_connection = True
                self._send_json(413, {'error': '请求内容过大'})
                return

        if method in ('GET', 'HEAD') and path == '/app.js':
            self._send_static(os.path.join(BASE_DIR, 'app.js'), 'application/javascript; charset=utf-8')
            return
        if method in ('GET', 'HEAD') and path == '/style.css':
            self._send_static(os.path.join(BASE_DIR, 'style.css'), 'text/css; charset=utf-8')
            return
        if path.startswith('/api/note-folders'):
            self._handle_folders(method, path, body or b'')
            return
        if path.startswith('/api/balance'):
            self._handle_balance(method, path, body or b'')
            return
        if path == '/api/note-media' and method == 'POST':
            self._handle_media_upload(body)
            return
        if path.startswith('/note-media/') and method in ('GET', 'HEAD'):
            self._handle_media_get(path)
            return

        if is_wupin_api(path):
            if not self._wupin_guard():
                return
            self._handle_wupin(method, path, query, body or b'')
            return

        if self._handle_mylife(method, path, body or b''):
            return

        if method in ('GET', 'HEAD'):
            if path in ('/items', '/items/'):
                self._serve_wupin_page()
                return
            # SPA：其余 GET 路径都返回我的空间 index.html
            self._send_static(os.path.join(BASE_DIR, 'index.html'), 'text/html; charset=utf-8')
            return

        self._send_json(404, {'error': 'not found'})

    def do_GET(self):
        self._dispatch()

    def do_HEAD(self):
        self._dispatch()

    def do_POST(self):
        self._dispatch()

    def do_PUT(self):
        self._dispatch()

    def do_PATCH(self):
        self._dispatch()

    def do_DELETE(self):
        self._dispatch()


class Server(socketserver.ThreadingMixIn, socketserver.TCPServer):
    """跳过 http.server 默认的 getfqdn()，OpenWrt 精简环境缺少 idna 编解码"""
    daemon_threads = True
    allow_reuse_address = True

    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name = 'mylife'
        self.server_port = self.server_address[1]


def main():
    ensure_dir(MEDIA_DIR)
    ensure_dir(DATA_DIR)
    wupin_init_db()
    srv = Server((LISTEN_HOST, LISTEN_PORT), Handler)
    sys.stderr.write('mylife unified backend listening on %s:%d (wupin data: %s)\n'
                     % (LISTEN_HOST, LISTEN_PORT, WUPIN_DIR))
    sys.stderr.flush()
    srv.serve_forever()


if __name__ == '__main__':
    main()
