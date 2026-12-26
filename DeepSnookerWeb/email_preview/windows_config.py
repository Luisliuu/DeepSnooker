"""Protect the optional local mail configuration with Windows user-scoped DPAPI."""
import ctypes as ct
import json
import sys


class _Blob(ct.Structure):
    _fields_ = [('size', ct.c_uint32), ('data', ct.c_void_p)]


def _convert(data, *, protect):
    if sys.platform != 'win32':
        raise ValueError('此配置需要在保存它的 Windows 用户下读取。')
    dll = ct.WinDLL('crypt32', use_last_error=True)
    convert = dll.CryptProtectData if protect else dll.CryptUnprotectData
    convert.argtypes = [ct.POINTER(_Blob), ct.c_void_p, ct.c_void_p, ct.c_void_p,
                        ct.c_void_p, ct.c_uint32, ct.POINTER(_Blob)]
    convert.restype = ct.c_int
    release = ct.WinDLL('kernel32').LocalFree
    release.argtypes = [ct.c_void_p]
    release.restype = ct.c_void_p
    src = ct.create_string_buffer(data)
    source, output = _Blob(len(data), ct.addressof(src)), _Blob()
    try:
        # CRYPTPROTECT_UI_FORBIDDEN only. Never set CRYPTPROTECT_LOCAL_MACHINE.
        if not convert(ct.byref(source), None, None, None, None, 1, ct.byref(output)):
            raise ValueError('Windows 无法处理本机发信配置，请检查登录用户和配置文件。')
        return ct.string_at(output.data, output.size)
    finally:
        ct.memset(src, 0, len(data))
        if output.data:
            ct.memset(output.data, 0, output.size)
            release(output.data)


def save(path, key, recipient):
    raw = json.dumps([key, recipient]).encode()
    encrypted = _convert(raw, protect=True)
    if _convert(encrypted, protect=False) != raw:
        raise ValueError('本机加密校验失败。')
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with path.open('xb') as out:
        out.write(encrypted)


def load(path):
    data = json.loads(_convert(path.read_bytes(), protect=False))
    if not isinstance(data, list) or len(data) != 2 or not all(isinstance(v, str) for v in data):
        raise ValueError('本机发信配置格式无效。')
    return tuple(data)
