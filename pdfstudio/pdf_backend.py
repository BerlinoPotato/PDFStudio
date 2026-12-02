"""Load the native PDF engine on first document operation, not window startup."""


def __getattr__(name):
    if name.startswith('__'):
        raise AttributeError(name)
    import fitz
    value = getattr(fitz, name)
    globals()[name] = value
    return value
