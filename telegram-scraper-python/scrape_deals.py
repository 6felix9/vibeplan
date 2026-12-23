import asyncio
import hashlib
import io
import logging
import os
import re
import sys
import threading
import time
from collections import Counter
import boto3
import requests
import psycopg
from datetime import date, datetime, timedelta, timezone
from telethon import TelegramClient
from telethon.tl.functions.messages import ImportChatInviteRequest
from telethon.errors import FloodWaitError, UserAlreadyParticipantError
from dotenv import find_dotenv, load_dotenv
from PIL import Image, ImageOps
from botocore.config import Config
from openai import (
    APIConnectionError,
    BadRequestError,
    InternalServerError,
    OpenAI,
    OpenAIError,
    RateLimitError,
)
from psycopg.rows import dict_row
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type
from pydantic import BaseModel, Field

# Load environment variables
load_dotenv(find_dotenv(".env.local"))

# Telethon waits out short flood waits by itself and only reports them at INFO level.
logging.basicConfig(format="%(name)s: %(message)s")
logging.getLogger("telethon.client.users").setLevel(logging.INFO)

API_ID_RAW = os.getenv('TELEGRAM_API_ID')
API_HASH = os.getenv('TELEGRAM_API_HASH')
SESSION_NAME = 'scraper_session'

DATABASE_URL = os.getenv('DATABASE_URL')

SOCLAAS_API_KEY = os.getenv('SOCLAAS_API_KEY')
SOCLAAS_BASE_URL = os.getenv('SOCLAAS_BASE_URL') or "https://soclaas-api.comp.nus.edu.sg/v1"
EXTRACTION_MODEL = "deepseek-v4.1-flash"
EXTRACTION_REASONING = "low"
# The app embeds search queries with the same model, so change both together.
EMBEDDING_MODEL = "bge-m3"
EMBEDDING_DIMENSIONS = 1024
EMBEDDING_BATCH_SIZE = 32

# Neon Object Storage. Each Neon branch has its own endpoint, so dev photos stay out of production.
PHOTO_ENDPOINT = (os.getenv('AWS_ENDPOINT_URL_S3') or "").rstrip("/")
PHOTO_BUCKET = "deal-photos"
PHOTO_MAX_SIZE = (960, 960)  # pixels; enough for the deal panel, the largest place a photo is shown
PHOTO_QUALITY = 75

SINGAPORE = timezone(timedelta(hours=8))
FIRST_RUN_LIMIT = 10       # posts read from a channel with no rows yet
MAX_POSTS_PER_RUN = 200    # per channel
CHUNK_SIZE = 5             # posts sent to the model at the same time
STUCK_AFTER = timedelta(days=7)
MAX_POST_AGE = timedelta(days=45)  # older posts are mostly expired deals, so catching up skips them

ALLOWED_CATEGORIES = {
    "Artsy",
    "Event",
    "Food",
    "Sports",
    "Shopping",
    "Offer",
    "Outdoor",
    "Games",
    "Culture",
    "Promo",
}
MAX_TITLE_LENGTH = 70
PLACEHOLDER_TITLES = {"", "featured deal", "untitled", "not applicable", "n/a", "none"}
DEAL_COLUMNS = [
    "id",
    "title",
    "category",
    "description",
    "image_url",
    "price",
    "time_info",
    "location",
    "discount",
    "vibe",
    "tags",
    "source_link",
    "channel_name",
    "message_id",
    "posted_at",
    "expires_on",
    "lat",
    "lng",
    "embedding_model",
    "embedding",
]


class DealExtraction(BaseModel):
    title: str = Field(description="Short, catchy name of the deal or activity, max 45 characters. Empty string if the post is not an actionable deal")
    category: str = Field(description="One of: Artsy, Event, Food, Sports, Shopping, Offer, Outdoor, Games, Culture, Promo")
    description: str = Field(description="Engaging summary of the deal in 1-2 sentences")
    price: str = Field(description="Price information. Use 'Free' if the deal is free. Use '1-for-1' if it is a buy-one-get-one deal. Use the dollar amount (e.g. '$18 entry', '$12-$22', '$28 per pax') if stated. Use 'Not Applicable' if the post is not an actionable deal (e.g. a guide, roundup, event listing with no offer, or general content). Return empty string only if a price genuinely exists but cannot be determined.")
    time_info: str = Field(description="Validity or timing, such as 'Daily, lunch onward', 'Valid till 31 May', or 'Fri, 8:30 PM'")
    last_valid_date: str = Field(description="Last day the deal can be used, as YYYY-MM-DD. Empty string if the post gives no end date")
    location: str = Field(description="Location name, such as 'Bugis', 'Multiple locations', or 'Tiong Bahru Studio'")
    discount: str = Field(description="Discount details, if any")
    vibe: str = Field(description="3-4 words describing the vibe")
    tags: list[str] = Field(description="2-3 short tags")

# Validate required variables
if not API_ID_RAW or not API_HASH:
    print("Error: Please set TELEGRAM_API_ID and TELEGRAM_API_HASH in your .env.local file.")
    sys.exit(1)

try:
    API_ID = int(API_ID_RAW)
except ValueError:
    print("Error: TELEGRAM_API_ID must be an integer.")
    sys.exit(1)

if not DATABASE_URL:
    print("Error: Please set DATABASE_URL in your .env.local file.")
    sys.exit(1)

if not SOCLAAS_API_KEY:
    print("Error: Please set SOCLAAS_API_KEY in your .env.local file.")
    sys.exit(1)

# max_retries=0 because the retry decorator below does the retrying.
soclaas_client = OpenAI(api_key=SOCLAAS_API_KEY, base_url=SOCLAAS_BASE_URL, timeout=120, max_retries=0)


def retry_on(*errors):
    return retry(
        retry=retry_if_exception_type(errors),
        wait=wait_exponential(multiplier=2, max=30),
        stop=stop_after_attempt(4),
        reraise=True,
    )


TEMPORARY_API_ERRORS = (APIConnectionError, RateLimitError, InternalServerError)

# Totals for the summary at the end of a run. Posts are processed in threads, hence the lock.
stats = Counter()
stats_lock = threading.Lock()


def count(name: str, amount: int = 1):
    with stats_lock:
        stats[name] += amount


def call_model(create, **request):
    """Makes one model request and counts it, its failure and the tokens it used."""
    count("model_calls")
    try:
        response = create(**request)
    except OpenAIError:
        count("failed_calls")
        raise
    usage = getattr(response, "usage", None)
    input_tokens = getattr(usage, "prompt_tokens", 0) or 0
    output_tokens = getattr(usage, "completion_tokens", 0) or 0
    count("input_tokens", input_tokens)
    count("output_tokens", output_tokens)
    count(f"input_tokens:{request['model']}", input_tokens)  # per model, because their rates differ
    count(f"output_tokens:{request['model']}", output_tokens)
    return response

# Target channels list (public usernames and invite links)
TARGET_CHANNELS = [
    "nusfoodies",
    "ThisCounted",
    "https://t.me/+K0Cj1uIDRDtjM2U1",
    "https://t.me/joinchat/TxqQuSdtT1fWlFFt",
    "goodlobang",
    "confirmgood"
]


# Each database call opens its own short connection. Neon can suspend while the models
# are working, and a connection must not be shared between threads.
def connect():
    return psycopg.connect(
        DATABASE_URL,
        prepare_threshold=None,  # DATABASE_URL goes through PgBouncer
        connect_timeout=15,
        row_factory=dict_row,
    )


@retry_on(psycopg.OperationalError)
def fetch_rows(sql: str, params: tuple = ()) -> list[dict]:
    with connect() as conn:
        return conn.execute(sql, params).fetchall()


@retry_on(psycopg.OperationalError)
def write_rows(sql: str, rows: list) -> int:
    """Runs the statement for every row in one transaction and returns the number of rows changed."""
    if not rows:
        return 0
    with connect() as conn, conn.cursor() as cur:
        cur.executemany(sql, rows)
        return cur.rowcount


def newest_message_id(channel_name: str) -> int | None:
    rows = fetch_rows("select max(message_id) as newest from deals where channel_name = %s", (channel_name,))
    return rows[0]["newest"]


def known_deal_ids(ids: list[str]) -> set[str]:
    return {row["id"] for row in fetch_rows("select id from deals where id = any(%s)", (ids,))}


def insert_deals(deals: list[dict]) -> int:
    columns = ", ".join(DEAL_COLUMNS)
    values = ", ".join(f"%({column})s" for column in DEAL_COLUMNS)
    return write_rows(f"insert into deals ({columns}) values ({values}) on conflict (id) do nothing", deals)


def clean_text(value: str) -> str:
    # Postgres text cannot hold NUL characters or lone surrogates.
    return value.replace("\x00", "").encode("utf-8", "ignore").decode().strip()


def shorten_title(title: str) -> str:
    """The model is asked for 45 characters but often goes a little over. Cut only long titles, between words."""
    if len(title) <= MAX_TITLE_LENGTH:
        return title
    return title[:MAX_TITLE_LENGTH + 1].rsplit(" ", 1)[0][:MAX_TITLE_LENGTH].rstrip(" ,:;&+-–—(") + "…"


def normalize_deal(extraction: DealExtraction) -> dict:
    deal = {
        key: clean_text(value) if isinstance(value, str) else value
        for key, value in extraction.model_dump().items()
    }
    deal["title"] = shorten_title(deal["title"])
    if deal["category"] not in ALLOWED_CATEGORIES:
        deal["category"] = "Offer"
    deal["tags"] = [tag for tag in (clean_text(tag).lower() for tag in deal["tags"]) if tag][:3]
    if not deal["tags"]:
        deal["tags"] = [deal["category"].lower(), "promo"]
    return deal


def is_actionable(deal: dict) -> bool:
    return deal["price"].lower() != "not applicable" and deal["title"].lower() not in PLACEHOLDER_TITLES


LIMITED_STOCK = re.compile(r"while (stocks?|supplies|supply) lasts?|limited (stocks?|quantit)", re.IGNORECASE)


def expiry_date(last_valid_date: str, posted_on: date, text: str) -> date:
    """The stated last day, or a guess counted from the post date when there is none we can use."""
    try:
        stated = date.fromisoformat(last_valid_date)
        if stated >= posted_on:
            return stated
    except ValueError:
        pass
    return posted_on + timedelta(days=14 if LIMITED_STOCK.search(text) else 30)


def clean_location_for_search(location: str) -> str:
    """Cleans up units, parentheses, and spelling of location names for search optimization."""
    # 1. Remove parenthetical descriptions like (Beside Waa Cow!), (Opp MRT)
    text = re.sub(r'\(.*?\)', '', location)

    # 2. Remove unit numbers like #01-06, #B1-23/24, #02-12A
    text = re.sub(r'#\s*[a-zA-Z0-9_-]+(?:\s*/\s*[a-zA-Z0-9_-]+)*', '', text)

    # 3. Remove unit numbers without # prefix like 04-24, B1-44C, L61-62, 01-114
    text = re.sub(r'\b[A-Z]?\d{1,2}-\d{2,3}[A-Z]?\b', '', text)

    # 4. Remove floor references like "Level 2", "L3", "L2-01"
    text = re.sub(r'(?i)\b(?:level|lvl|floor)\s*\d+\b', '', text)

    # 5. Replace common spelling variations (like "center" -> "centre")
    text = re.sub(r'(?i)\bcenter\b', 'centre', text)

    # 6. Remove excess spaces and trailing commas/pipes
    text = re.sub(r'\s+', ' ', text).strip().strip(',').strip()

    return text


NUS_KEYWORDS = ['nus ', 'utown', 'u-town', 'com 2', 'com2', 'clb', 'central library',
                'pgp', 'yusof ishak', 'kent ridge', 'bukit timah campus', 'md11',
                'techno edge', 'flavours', 'the ridge', 'lt27', 'university hall']

def _is_nus_location(location: str) -> bool:
    lower = location.lower()
    return any(k in lower for k in NUS_KEYWORDS)


class OneMapClient:
    def __init__(self):
        self.email = os.getenv("ONEMAP_API_EMAIL")
        self.password = os.getenv("ONEMAP_API_PASSWORD")
        self.token = None
        self.token_expiry = 0  # Unix timestamp

    def get_token(self) -> str | None:
        """Retrieves a cached token or requests a new one if expired."""
        now = time.time()
        
        # If token exists and has at least 12 hours left (out of 72 hours), reuse it
        if self.token and now < (self.token_expiry - 43200):
            return self.token

        if not self.email or not self.password:
            print("Warning: ONEMAP_API_EMAIL or ONEMAP_API_PASSWORD environment variables not set.")
            return None

        try:
            url = "https://www.onemap.gov.sg/api/auth/post/getToken"
            response = requests.post(url, json={
                "email": self.email,
                "password": self.password
            }, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                self.token = data.get("access_token")
                # Set expiry timestamp (3 days = 259,200 seconds)
                self.token_expiry = now + 259200
                print("OneMap access token successfully generated/refreshed.")
                return self.token
            else:
                print(f"Failed to fetch OneMap token: {response.status_code} {response.text}")
        except Exception as e:
            print(f"Error authenticating with OneMap: {e}")
        
        return None

    def _query(self, token: str, search_val: str) -> dict | None:
        """Single OneMap search query; returns first result or None."""
        try:
            response = requests.get(
                "https://www.onemap.gov.sg/api/common/elastic/search",
                params={"searchVal": search_val, "returnGeom": "Y", "getAddrDetails": "N"},
                headers={"Authorization": token},
                timeout=10,
            )
            if response.status_code == 200:
                data = response.json()
                if data.get("found", 0) > 0:
                    return data["results"][0]
            elif response.status_code == 401:
                return "401"
        except Exception as e:
            print(f"OneMap search API request failed: {e}")
        return None

    def search_location(self, location_name: str, _retry: bool = False) -> dict | None:
        """Queries the OneMap search endpoint using the access token."""
        token = self.get_token()
        if not token or not location_name:
            return None

        cleaned_name = clean_location_for_search(location_name)
        if not cleaned_name:
            return None

        result = self._query(token, cleaned_name)

        if result == "401":
            if _retry:
                return None
            print("OneMap token unauthorized (401). Retrying with a fresh token...")
            self.token = None
            self.token_expiry = 0
            return self.search_location(location_name, _retry=True)

        if result:
            return result

        # Full string returned nothing — try each segment split by common delimiters
        segments = re.split(r'[,|;&]|\s+-\s+|\s+and\s+', cleaned_name)
        for segment in segments:
            segment = segment.strip().strip(',').strip()
            if len(segment) < 3:
                continue
            seg_result = self._query(token, segment)
            if seg_result and seg_result != "401":
                return seg_result

        return None

# Instantiate OneMap client globally
onemap_client = OneMapClient()


def estimate_coordinates(location: str | None) -> tuple[float | None, float | None]:
    if not location:
        return None, None

    # 1. NUS campus shorthand — OneMap doesn't index internal campus names
    if _is_nus_location(location):
        return 1.2976, 103.7767

    # 2. Attempt geocoding using OneMap API
    result = onemap_client.search_location(location)
    if result:
        try:
            lat = float(result["LATITUDE"])
            lng = float(result["LONGITUDE"])
            return lat, lng
        except (ValueError, KeyError, TypeError):
            pass

    # 3. Fallback: Keyword lookup
    text = location.lower()
    known_locations = [
        ("orchard", 1.3048, 103.8318),
        ("somerset", 1.3003, 103.8377),
        ("bugis", 1.2992, 103.8556),
        ("tiong bahru", 1.2846, 103.8326),
        ("chinatown", 1.2836, 103.8439),
        ("marina bay", 1.2834, 103.8607),
        ("dhoby ghaut", 1.2989, 103.8466),
        ("haji lane", 1.3009, 103.8593),
        ("joo chiat", 1.3148, 103.9003),
        ("civic district", 1.2905, 103.8515),
    ]

    for hint, lat, lng in known_locations:
        if hint in text:
            return lat, lng

    return None, None



def build_embedding_text(deal: dict) -> str:
    # Same fields as embeddingText in vibeplan-app/scripts/embed-deals.mjs.
    def field(key: str, default: str = "") -> str:
        value = deal.get(key)
        return default if value is None else value

    return "\n".join(
        [
            field("title"),
            field("description"),
            f"Category: {field('category')}",
            f"Location: {field('location', 'Singapore')}",
            f"Price: {field('price')}",
            f"Discount: {field('discount')}",
            f"Vibe: {field('vibe')}",
            f"Tags: {', '.join(deal.get('tags') or [])}",
        ]
    )


@retry_on(*TEMPORARY_API_ERRORS)
def request_embeddings(texts: list[str]) -> list[list[float]]:
    response = call_model(
        soclaas_client.embeddings.create, model=EMBEDDING_MODEL, input=texts, encoding_format="float"
    )
    vectors = [item.embedding for item in sorted(response.data, key=lambda item: item.index)]
    if len(vectors) != len(texts) or any(len(vector) != EMBEDDING_DIMENSIONS for vector in vectors):
        raise ValueError("unexpected number or size of embeddings")
    return vectors


def add_embeddings(deals: list[dict]) -> bool:
    """Sets embedding and embedding_model on each deal. On failure both stay null, for backfill-embeddings."""
    for deal in deals:
        deal["embedding"] = deal["embedding_model"] = None
    if not deals:
        return True
    try:
        vectors = request_embeddings([build_embedding_text(deal) for deal in deals])
    except (OpenAIError, ValueError) as e:
        print(f"  ⚠️ Embedding failed. Deals have no embedding. Error: {e}")
        return False
    for deal, vector in zip(deals, vectors):
        deal["embedding"] = str(vector)  # "[0.1, 0.2]" is also how pgvector writes a vector
        deal["embedding_model"] = EMBEDDING_MODEL
    return True


def create_photo_storage():
    if not all(os.getenv(name) for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION")) or not PHOTO_ENDPOINT:
        print("ℹ️  Photo storage is not set up. Deals are saved without photos.")
        return None
    return boto3.client(
        "s3",
        endpoint_url=PHOTO_ENDPOINT,
        region_name=os.getenv("AWS_REGION"),
        config=Config(
            s3={"addressing_style": "path"},
            retries={"mode": "standard", "total_max_attempts": 4},
            connect_timeout=15,
            read_timeout=30,
        ),
    )


photo_storage = create_photo_storage()


def compress_photo(data: bytes) -> bytes:
    """Shrinks a photo to a small WebP. The new file has no metadata such as GPS position."""
    with Image.open(io.BytesIO(data)) as image:
        image = ImageOps.exif_transpose(image).convert("RGB")
        image.thumbnail(PHOTO_MAX_SIZE)
        output = io.BytesIO()
        image.save(output, "WEBP", quality=PHOTO_QUALITY, method=6)
        return output.getvalue()


def upload_photo(data: bytes) -> str:
    """Uploads the photo and returns its public URL."""
    photo = compress_photo(data)
    # Named after its content: the same photo is stored once, a URL never changes what it shows,
    # and the name cannot reveal a private channel's invite hash the way a deal id would.
    key = f"{hashlib.sha256(photo).hexdigest()[:32]}.webp"
    photo_storage.put_object(
        Bucket=PHOTO_BUCKET,
        Key=key,
        Body=photo,
        ContentType="image/webp",
        CacheControl="public, max-age=31536000, immutable",
    )
    return f"{PHOTO_ENDPOINT}/{PHOTO_BUCKET}/{key}"


async def add_photo(client, msg, deal: dict):
    """Sets image_url from the post's photo or link preview. It stays null without one, or on failure."""
    if photo_storage is None or not msg.photo:
        return
    try:
        data = await client.download_media(msg.photo, file=bytes)
        if data:
            deal["image_url"] = await asyncio.to_thread(upload_photo, data)
    except Exception as e:
        count("photo_failures")
        print(f"  ⚠️ No photo for message {msg.id}: {type(e).__name__}.")


INSTRUCTIONS = """
You are an AI assistant that extracts details of deals, promos, activities, and food offers from Singapore Telegram channel posts.
Analyze the Telegram message and return structured data for the deal.

Use the schema descriptions exactly. If a field is not present in the message, return an empty string for that field. Return 2-3 short tags.
Call save_deal exactly once with every field filled in. Do not reply with text.

For the price field specifically:
- "Free" → if the deal/event is free
- "1-for-1" → if it is a buy-one-get-one or 1-for-1 promotion
- Dollar amount → if the price is stated (e.g. "$12", "$8-$15", "$28 per pax")
- "Not Applicable" → if the post is a guide, roundup, listicle, general content, or event with no specific offer
- Empty string → only if a price clearly exists but cannot be read from the message

For the last_valid_date field specifically:
- Work it out from the date the message was posted, not from today's date
- "today only" → the posted date; "this weekend" → the Sunday of that weekend; a date range → its last day
- If a date has no year, use the first such date on or after the posted date, which can be in the next year
- Empty string → if the message gives no end date, such as "while stocks last" or "daily"
"""


# SoCLaaS does not enforce response schemas, so the model fills in a tool call instead.
SAVE_DEAL_TOOL = {
    "type": "function",
    "function": {
        "name": "save_deal",
        "description": "Save the details extracted from the Telegram post.",
        "parameters": DealExtraction.model_json_schema(),
    },
}


# ValueError covers a missing tool call or arguments that do not fit the schema, which a second try often fixes.
@retry_on(*TEMPORARY_API_ERRORS, ValueError)
def extract_deal(text: str, posted_on: date) -> dict:
    """Raises if there is still no usable answer after the retries."""
    response = call_model(
        soclaas_client.chat.completions.create,
        model=EXTRACTION_MODEL,
        reasoning_effort=EXTRACTION_REASONING,
        messages=[
            {"role": "system", "content": INSTRUCTIONS},
            {
                "role": "user",
                "content": f'Posted on: {posted_on:%A, %Y-%m-%d} (Singapore time)\n\nTelegram message:\n"""\n{text}\n"""',
            },
        ],
        tools=[SAVE_DEAL_TOOL],
    )
    calls = response.choices[0].message.tool_calls if response.choices else None
    try:
        if not calls:
            raise ValueError("the model did not call save_deal")
        return normalize_deal(DealExtraction.model_validate_json(calls[0].function.arguments))
    except ValueError:
        count("failed_calls")
        raise


def process_message(msg, channel_name: str, source_link: str) -> dict | None:
    """Returns the row for a post, or None if the post should be skipped. Raises on a temporary failure."""
    posted_on = msg.date.astimezone(SINGAPORE).date()
    count("posts_checked")
    try:
        deal = extract_deal(msg.text, posted_on)
    except (BadRequestError, ValueError) as e:
        # The problem is this post, not the service, so trying again tomorrow would not help.
        count("unreadable")
        print(f"  ⚠️ Skipping message {msg.id}: the model could not read it ({type(e).__name__}).")
        return None
    if not is_actionable(deal):
        count("not_deals")
        print(f"  Skipping message {msg.id}: not a deal.")
        return None

    lat, lng = estimate_coordinates(deal["location"])
    last_valid_date = deal.pop("last_valid_date")
    return {
        **deal,
        "id": f"{channel_name}:{msg.id}",
        "image_url": None,  # set by add_photo; the app shows a category image when null
        "source_link": source_link,
        "channel_name": channel_name,
        "message_id": msg.id,
        "posted_at": msg.date,
        "expires_on": expiry_date(last_valid_date, posted_on, f"{deal['time_info']}\n{msg.text}"),
        "lat": lat,
        "lng": lng,
    }


async def save_new_deals(client, messages: list, channel_name: str, channel_input: str) -> int:
    """
    Saves the deals in messages, which must be oldest first.

    The newest saved message_id is where the next run starts, so nothing newer than a
    post that failed may be saved: it stops at that post and raises.
    """
    oldest = datetime.now(timezone.utc) - MAX_POST_AGE
    messages = [
        msg for msg in messages if msg.date > oldest and msg.text and len(msg.text.strip()) >= 10
    ]
    known = await asyncio.to_thread(known_deal_ids, [f"{channel_name}:{msg.id}" for msg in messages])
    messages = [msg for msg in messages if f"{channel_name}:{msg.id}" not in known]

    saved = 0
    for start in range(0, len(messages), CHUNK_SIZE):
        chunk = messages[start:start + CHUNK_SIZE]
        results = await asyncio.gather(
            *[
                asyncio.to_thread(
                    process_message,
                    msg,
                    channel_name,
                    channel_input if channel_input.startswith("https://") else f"https://t.me/{channel_name}/{msg.id}",
                )
                for msg in chunk
            ],
            return_exceptions=True,
        )

        deals = []
        photos = []
        failure = None
        service_works = any(not isinstance(result, BaseException) for result in results)
        for msg, result in zip(chunk, results):
            if isinstance(result, BaseException):
                # A post that still fails after a week while others succeed would block the channel forever.
                if service_works and datetime.now(timezone.utc) - msg.date > STUCK_AFTER:
                    count("failed_posts")
                    print(f"  ⚠️ Giving up on message {msg.id}: {type(result).__name__}.")
                    continue
                failure = result
                count("failed_posts")
                print(f"  ❌ Message {msg.id} failed. The next run starts again from here.")
                break
            if result:
                deals.append(result)
                photos.append(add_photo(client, msg, result))

        await asyncio.gather(*photos)
        embedded = await asyncio.to_thread(add_embeddings, deals)
        inserted = await asyncio.to_thread(insert_deals, deals)
        saved += inserted
        count("added", inserted)
        count("without_photo", sum(deal["image_url"] is None for deal in deals))
        count("without_location", sum(deal["lat"] is None for deal in deals))
        count("without_embedding", 0 if embedded else len(deals))
        for deal in deals:
            print(f"  ✅ Saved deal to database: {deal['title']}")
        if failure:
            raise failure
    return saved


async def open_channel(client, channel_input: str):
    """Finds the channel, and joins it first if it is private and the account is not a member yet."""
    try:
        return await client.get_entity(channel_input)
    except ValueError:  # Telethon's error for an invite link to a channel we have not joined
        if not channel_input.startswith("https://"):
            raise
    try:
        await client(ImportChatInviteRequest(re.split(r"\+|joinchat/", channel_input)[-1]))
        print("Joined the private channel.")
    except UserAlreadyParticipantError:
        pass
    return await client.get_entity(channel_input)


async def scrape_channel(client, channel_input: str) -> int:
    channel_name = (
        channel_input.split("/")[-1].replace("+", "invite_")
        if channel_input.startswith("https://")
        else channel_input.replace("@", "")
    )
    entity = await open_channel(client, channel_input)
    newest = await asyncio.to_thread(newest_message_id, channel_name)

    if newest is None:
        messages = await client.get_messages(entity, limit=FIRST_RUN_LIMIT)
        return await save_new_deals(client, list(reversed(messages)), channel_name, channel_input)

    while True:
        messages = await client.get_messages(entity, min_id=newest, reverse=True, limit=MAX_POSTS_PER_RUN)
        saved = await save_new_deals(client, messages, channel_name, channel_input)
        if saved or len(messages) < MAX_POSTS_PER_RUN:
            return saved
        # A full batch without one deal leaves no row to mark the progress, so the next run would
        # read the same batch again. Go past it now.
        newest = messages[-1].id


def estimate_cost() -> str:
    """The run's cost in USD at SoCLaaS reference rates. It counts against the key's budget; nothing is billed."""
    try:
        rates = {model.id: model.model_extra["soclaas"] for model in soclaas_client.models.list().data}
        microdollars = sum(
            stats[f"{kind}_tokens:{model}"] * rates[model][f"{kind}_microdollars_per_million_tokens"]
            for model in (EXTRACTION_MODEL, EMBEDDING_MODEL)
            for kind in ("input", "output")
        ) / 1_000_000
    except (OpenAIError, KeyError, TypeError) as e:
        print(f"  ⚠️ Could not get model rates: {type(e).__name__}.")
        return "not available"
    return f"${microdollars / 1_000_000:.4f}"


def build_summary(channels: list[tuple[str, Counter, bool]], seconds: float) -> str:
    """The end-of-run totals as Markdown, which also reads well in a plain log."""
    failed = sum(not ok for _, _, ok in channels)
    minutes, seconds = divmod(round(seconds), 60)
    rows = [
        ("New deals added", stats["added"]),
        ("Posts checked", stats["posts_checked"]),
        ("Skipped: not a deal", stats["not_deals"]),
        ("Skipped: could not be read", stats["unreadable"]),
        ("Posts that failed", stats["failed_posts"]),
        ("Channels that failed", f"{failed} of {len(channels)}"),
        ("Model calls (failed)", f"{stats['model_calls']} ({stats['failed_calls']})"),
        ("Tokens in / out", f"{stats['input_tokens']:,} / {stats['output_tokens']:,}"),
        ("Estimated cost (not billed)", estimate_cost()),
        ("Added without a photo (upload errors)", f"{stats['without_photo']} ({stats['photo_failures']})"),
        ("Added without a map location", stats["without_location"]),
        ("Added without an embedding", stats["without_embedding"]),
        ("Time taken", f"{minutes}m {seconds}s"),
    ]
    lines = [f"## {'❌' if failed else '✅'} Scrape summary", "", "| Stat | Value |", "| --- | --- |"]
    lines += [f"| {name} | {value} |" for name, value in rows]
    lines += ["", "| Channel | Added | Checked | Status |", "| --- | --- | --- | --- |"]
    lines += [
        f"| {label} | {totals['added']} | {totals['posts_checked']} | {'OK' if ok else 'Failed'} |"
        for label, totals, ok in channels
    ]
    return "\n".join(lines)


def publish_summary(summary: str):
    print("-" * 60)
    print(summary)
    # GitHub Actions shows this file on the run's page.
    path = os.getenv("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as file:
            file.write(summary + "\n")


async def scrape_channels() -> bool:
    """Scrapes the channels one by one. Returns False if any of them failed."""
    failed = []
    channels = []  # (label, totals, succeeded) for the summary
    started = time.monotonic()
    async with TelegramClient(SESSION_NAME, API_ID, API_HASH) as client:
        for number, channel_input in enumerate(TARGET_CHANNELS, start=1):
            # An invite link lets anyone join, so keep it out of the logs.
            private = channel_input.startswith("https://")
            label = f"private channel #{number}" if private else channel_input
            print("-" * 60)
            print(f"Processing target: {label}...")
            before = stats.copy()
            failures_before = len(failed)
            try:
                saved = await scrape_channel(client, channel_input)
                print(f"Done with {label}. Added {saved} new deals.")
            except FloodWaitError as e:
                print(f"❌ Telegram flood wait on {label}: Telegram asks to wait {e.seconds} seconds.")
                failed.append(label)
            except Exception as e:
                message = str(e)
                if private:
                    message = message.replace(re.split(r"\+|joinchat/", channel_input)[-1], "***")
                print(f"❌ Error scraping {label}: {type(e).__name__}: {message}")
                failed.append(label)
            channels.append((label, stats - before, len(failed) == failures_before))

    if failed:
        print(f"Failed channels: {', '.join(failed)}")
    publish_summary(build_summary(channels, time.monotonic() - started))
    return not failed


def backfill_missing_embeddings() -> bool:
    rows = fetch_rows(
        """
        select id, title, description, category, price, discount, location, vibe, tags
        from deals
        where embedding is null or embedding_model is distinct from %s
        order by id
        """,
        (EMBEDDING_MODEL,),
    )
    print(f"Backfilling embeddings for {len(rows)} deals...")

    for start in range(0, len(rows), EMBEDDING_BATCH_SIZE):
        batch = rows[start:start + EMBEDDING_BATCH_SIZE]
        if not add_embeddings(batch):
            return False
        write_rows(
            "update deals set embedding = %(embedding)s, embedding_model = %(embedding_model)s where id = %(id)s",
            batch,
        )
        print(f"  ✅ Backfilled {start + len(batch)} of {len(rows)}")
    return True


def backfill_coordinates():
    updated = 0
    skipped = 0
    errors = 0

    print("Starting coordinate backfill...")
    rows = fetch_rows("select id, location, lat, lng from deals where location <> '' order by id")

    for row in rows:
        new_lat, new_lng = estimate_coordinates(row["location"])

        if row["lat"] == new_lat and row["lng"] == new_lng:
            skipped += 1
            continue

        try:
            write_rows("update deals set lat = %s, lng = %s where id = %s", [(new_lat, new_lng, row["id"])])
            updated += 1
        except psycopg.Error as e:
            print(f"  Error updating a deal: {e}")
            errors += 1

        time.sleep(0.3)

    print(f"\nDone. Updated: {updated}, Skipped (unchanged): {skipped}, Errors: {errors}")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "backfill-embeddings":
        ok = backfill_missing_embeddings()
    elif command == "backfill-coordinates":
        backfill_coordinates()
        ok = True
    else:
        ok = asyncio.run(scrape_channels())
    sys.exit(0 if ok else 1)
