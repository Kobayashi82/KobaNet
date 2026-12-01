#!/usr/bin/env python3
# KobaNet: what matters in an email, by plain rules (no AI): its text and links, the verification code, the one action
# link (verify, confirm, sign in…) and the first useful lines. Shared by projectai-mailwatch (Telegram notices) and
# projectai-mailapi (the browser extension). Installed as /usr/local/lib/projectai/projectai_mailtext.py.
import html.parser
import re
import urllib.parse


# ---------------------------------------------------------------------------------------------------------------------
# What matters in the body
# ---------------------------------------------------------------------------------------------------------------------

class HtmlText(html.parser.HTMLParser):
    """HTML mail → plain lines plus its links with their visible text (or the image's alt for picture buttons)."""

    BLOCK = {"p", "div", "br", "tr", "li", "h1", "h2", "h3", "h4", "h5", "h6", "table", "td", "th", "hr", "blockquote",
             "center", "section", "article", "header", "footer", "ul", "ol", "title"}
    SKIP = {"style", "script", "head", "title"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.links, self.skip, self.href, self.anchor = [], [], 0, None, []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in self.SKIP:
            self.skip += 1
        if tag in self.BLOCK:
            self.parts.append("\n")
        if tag == "a":
            self.href, self.anchor = attrs.get("href"), []
        if tag == "img" and self.href is not None and attrs.get("alt"):
            self.anchor.append(attrs["alt"])

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        if tag in self.BLOCK:
            self.parts.append("\n")
        if tag == "a" and self.href is not None:
            self.links.append((self.href, " ".join(" ".join(self.anchor).split())))
            self.href = None

    def handle_data(self, data):
        if self.skip:
            return
        self.parts.append(data)
        if self.href is not None:
            self.anchor.append(data)


def body_of(msg):
    """(lines of text, [(url, link text)]): from the plain part if there is one, the links preferably from the HTML
    part (they come with their button text there)."""
    plain = rich = None
    try:
        for part in msg.walk():
            if part.is_multipart() or part.get_content_disposition() == "attachment":
                continue
            kind = part.get_content_type()
            if kind == "text/plain" and plain is None:
                plain = part.get_content()
            elif kind == "text/html" and rich is None:
                rich = part.get_content()
    except Exception:  # odd charsets or broken MIME: whatever was read so far
        pass
    links, words = [], ""
    if rich:
        parser = HtmlText()
        try:
            parser.feed(rich)
            parser.close()
        except Exception:
            pass
        links, words = parser.links, "".join(parser.parts)
    if plain and plain.strip():
        words = plain
        if not links:
            links = [(u, "") for u in re.findall(r"https?://[^\s<>\"'\])]+", plain)]
    lines = [" ".join(line.replace("‌", "").replace(" ", " ").split()) for line in words.splitlines()]
    return [line for line in lines if line], links


CODE_WORDS = re.compile(
    r"c[oó]digo|\bcode\b|\bcodes\b|\botp\b|\bpin\b|verif|one[- ]time|single[- ]use|un solo uso|passcode|\btoken\b|"
    r"\bclave\b|security code|login code|access code|confirmation|confirmaci[oó]n|\bpasscode\b|2fa|two[- ]factor",
    re.I)
# -- 4 to 8 digits (maybe split as 123 456 / 123-456), or 5 to 10 letters+digits with at least one digit (AB12CD).
CODE = re.compile(r"(?<![\w.,/:#@-])(\d{3}[ -]\d{3}|\d{4,8}|(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{2,5}-?[A-Z0-9]{3,5})"
                  r"(?![\w.,/:@%€$-]|\s?(?:€|eur|usd|\$|%|px|gb|mb|kb))", re.I)


def looks_like_code(token, line):
    digits = re.sub(r"\D", "", token)
    if not digits:
        return False
    if re.fullmatch(r"(19|20)\d\d", token) and re.search(r"©|copyright|\b(19|20)\d\d\b.*(rights|derechos)", line, re.I):
        return False  # a copyright year
    if re.fullmatch(r"\d{4,5}", token) and re.search(r"\b(cp|c\.p\.|calle|street|ave|avenida|piso|zip)\b", line, re.I):
        return False  # a postal code / address
    if len(set(digits)) == 1 and len(digits) < 4:
        return False
    return True


def find_code(subject, lines):
    """The verification code: a code-looking token on a line next to words like 'código', 'code', 'OTP'... A line
    that is only the code (big code in the middle of the mail) wins over one inside a sentence."""
    best = None
    for i, line in enumerate(lines[:80]):
        near = " ".join(lines[max(0, i - 3):i + 2])
        if not CODE_WORDS.search(near) and not (i < 15 and CODE_WORDS.search(subject)):
            continue
        for match in CODE.finditer(line):
            token = match.group(1)
            if not looks_like_code(token, line):
                continue
            alone = len(line) <= len(token) + 4
            if not alone and not CODE_WORDS.search(line):
                continue  # inside a sentence, the sentence itself must talk about a code (not an address nearby)
            score = (3 if alone else 1) + (2 if CODE_WORDS.search(line) else 0) + (1 if token.isdigit() else 0)
            if best is None or score > best[0]:
                best = (score, token)
    lead = re.match(r"^\s*([A-Z0-9][A-Z0-9-]{3,11})\s*(?:is your|es tu|est votre|ist dein|[-–:|])", subject)
    # -- "123456 is your X verification code", "PKRZQI is your Gravatar code", "588825 – Your Twitch Login Code": the
    # -- subject leading with the code is the surest sign (letters-only codes are only trusted this way).
    if lead and CODE_WORDS.search(subject) and (re.search(r"\d", lead.group(1)) or (
            lead.group(1).isupper() and re.search(r"\b(is your|es tu)\b", subject, re.I))):
        return lead.group(1)
    if best is None:  # the code in the subject itself ("123456 is your code")
        for match in CODE.finditer(subject):
            if CODE_WORDS.search(subject) and looks_like_code(match.group(1), subject):
                return match.group(1)
    return best[1] if best else None


GOOD_LINK = re.compile(
    r"verif|confirm|activa|validat|valida|reset|restablec|recuper|password|contrase|sign[ -]?in|log[ -]?in|"
    r"iniciar sesi|acceder|magic|token|approve|aprobar|autoriz|authori|accept|aceptar|unete|join|invit|"
    r"complete|completar|continu|get started|empezar|setup|set up|create account|crear cuenta|email/|/auth", re.I)
BAD_LINK = re.compile(
    r"unsubscribe|baja|darse de baja|desuscrib|preferenc|privacy|privacidad|terms|t[eé]rminos|condiciones|legal|"
    r"cookies|help|ayuda|support|soporte|contact|facebook|twitter|x\.com/|instagram|linkedin|youtube|tiktok|"
    r"discord\.gg|apps\.apple|play\.google|view in (your )?browser|ver en (el )?navegador|online version|"
    r"versi[oó]n web|mailto:|tel:|\.(png|jpe?g|gif|svg)(\?|$)|report|denunciar|not you|no fuiste|didn.t request|"
    r"no lo solicitaste|manage|gestionar|blog|careers|empleo", re.I)


RESET_LINK = re.compile(r"reset|restablec|recuper|recover|password|contrase", re.I)


def find_link(links, code=None):
    """The one link that matters (verify, confirm, reset, sign in…), judged by the button text first and the address
    second. Social, unsubscribe, privacy, help and image links never win. None when nothing looks like an action.
    With a code in the mail, a reset-password link is the «wasn't you?» one, never the point: it's left out."""
    best = None
    for order, (url, words) in enumerate(links[:200]):
        url = (url or "").strip()
        if not url.lower().startswith(("http://", "https://")):
            continue
        address = urllib.parse.unquote(url.split("?")[0])
        if code and (RESET_LINK.search(words or "") or RESET_LINK.search(address)):
            continue
        score = 0
        if words and GOOD_LINK.search(words):
            score += 4
        if GOOD_LINK.search(address):
            score += 2
        if (words and BAD_LINK.search(words)) or BAD_LINK.search(address.split("?")[0]):
            score -= 6
        if score > 0 and (best is None or score > best[0]):
            best = (score, url, words)
    return best[1:] if best else None


GREETING = re.compile(r"^(hola|hello|hi|hey|dear|estimad[oa]s?|buen[oa]s?( d[ií]as| tardes| noches)?|querid[oa]|"
                      r"saludos|bienvenid[oa]|welcome)\b.{0,40}[,!:]?$", re.I)
NOISE = re.compile(r"^(view|ver) (this |el )?(email|correo|mensaje)|in your browser|en (tu|el) navegador|"
                   r"^\[?image|^https?://|^\W+$|^(unsubscribe|darse de baja)|@media|{|}", re.I)


def find_summary(subject, lines, code, link_words):
    """The first useful lines of the text (no greeting, no 'view in browser', no repeating the subject, no lines that
    are just the code or the button), about two sentences, at most ~240 characters."""
    out, size = [], 0
    subject_l = subject.lower().strip()
    for line in lines[:60]:
        low = line.lower()
        if len(line) < 3 or GREETING.match(line) or NOISE.search(line) or low == subject_l:
            continue
        if code and line.replace(" ", "") == code.replace(" ", ""):
            continue
        if link_words and low == link_words.lower():
            continue
        if line.startswith(">") or re.match(r"^(on|el) .{5,80} (wrote|escribi[oó]):$", low):
            break  # a quoted earlier mail starts here
        if re.search(r"©|all rights reserved|derechos reservados", low):
            break  # legal footer
        if re.match(r"^(--|__|regards|saludos|best|thanks|gracias|un saludo|atentamente|cordialmente)\b", low):
            break  # signature / sign-off
        out.append(line)
        size += len(line)
        if size >= 160 or len(out) >= 4:
            break
    summary = " ".join(out)
    return summary if len(summary) <= 240 else summary[:237].rsplit(" ", 1)[0] + "…"
