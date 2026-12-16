// خادم موقع سوق العز على Cloudflare
// - صفحة الإعلان /ad/123 تُبنى على الخادم: تظهر صورة الإعلان وسعره عند مشاركته في واتساب، وتقرؤها محركات البحث
// - /sitemap-ads.xml خريطة الإعلانات النشطة، تتحدث تلقائيًا
// - صفحة هبوط الحملات /go/snap1 مع عدّاد الزيارات وضغطات التحميل
// - بقية الملفات تُقدَّم كما هي من المجلد

const SITE = 'https://souqal3z.com';
const LIFETIME_DAYS = 30;
const SYMBOLS = { SAR: 'ر.س', AED: 'د.إ', KWD: 'د.ك', QAR: 'ر.ق', BHD: 'د.ب', OMR: 'ر.ع' };
const GENDER = { male: 'ذكر', female: 'أنثى', mixed: 'مختلط' };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }

    const hit = url.pathname.match(/^\/go\/([a-z0-9-]{2,30})\/(view|click)$/);
    if (hit) {
      if (request.method !== 'POST') return new Response(null, { status: 405 });
      ctx.waitUntil(countCampaign(hit[1], hit[2], request, env));
      return new Response(null, { status: 204 });
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      const go = url.pathname.match(/^\/go\/([a-z0-9-]{2,30})\/?$/);
      if (go) return goRedirect(go[1], request, env, ctx);
      // روابط تفتح التطبيق مباشرة (آيفون وأندرويد)
      if (url.pathname === '/.well-known/apple-app-site-association' || url.pathname === '/apple-app-site-association') {
        return json(appleAppSiteAssociation(env));
      }
      if (url.pathname === '/.well-known/assetlinks.json') return json(assetLinks(env));
      const match = url.pathname.match(/^\/ad\/(\d+)\/?$/);
      const legacyId = url.pathname === '/ad.html' ? url.searchParams.get('id') : null;
      if (match) return adPage(Number(match[1]), request, env);
      if (legacyId && /^\d+$/.test(legacyId)) return adPage(Number(legacyId), request, env);
      const invite = url.pathname.match(/^\/i\/([A-Za-z0-9]{5})\/?$/);
      if (invite) return invitePage(invite[1].toUpperCase(), request, env);
      const land = url.pathname.match(LAND_RE);
      if (land) return landingPage(land[1], land[2], land[3], env);
      if (url.pathname === '/sitemap-ads.xml') return sitemap(env);
      if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    }
    return env.ASSETS.fetch(request);
  },
};

const IOS_STORE = 'https://apps.apple.com/app/id6832979469';

// رابط الحملة: الجوال يروح للمتجر مباشرة (آيفون ← App Store، أندرويد ← Google Play) بعد ما ننحسب الوصول
// الكمبيوتر والروبوتات (معاينة الروابط) ياخذون صفحة الحملة بدون عدّ من الخادم
const BOT = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|curl|wget|python|headless/i;
function goRedirect(slug, request, env, ctx) {
  const ua = request.headers.get('user-agent') || '';
  const android = /android/i.test(ua);
  const ios = /iphone|ipad|ipod/i.test(ua);
  if ((!android && !ios) || BOT.test(ua)) return goPage(slug, request, env);
  if (request.method === 'GET') {
    ctx.waitUntil(countCampaign(slug, 'view', request, env).then(() => countCampaign(slug, 'click', request, env)));
  }
  const referrer = encodeURIComponent(`utm_source=${slug}&utm_campaign=${slug}`);
  const target = android
    ? `https://play.google.com/store/apps/details?id=${env.ANDROID_PACKAGE}&referrer=${referrer}`
    : IOS_STORE;
  return new Response(null, { status: 302, headers: { Location: target, 'Cache-Control': 'no-store' } });
}

// صفحة الحملة: زر التحميل يفتح متجر جوال الزائر، واسم الحملة يظهر في تقارير Google Play
async function goPage(slug, request, env) {
  const res = await env.ASSETS.fetch(new Request(new URL('/go.html', request.url)));
  if (!res.ok) return res;
  let page = await res.text();
  if (/android/i.test(request.headers.get('user-agent') || '')) {
    const referrer = encodeURIComponent(`utm_source=${slug}&utm_campaign=${slug}`);
    page = page.replaceAll(IOS_STORE, `https://play.google.com/store/apps/details?id=${env.ANDROID_PACKAGE}&amp;referrer=${referrer}`);
  }
  return html(page, 200, 0);
}

// القاعدة تتجاهل أي حملة غير مسجّلة في جدول campaigns، وتعطّل العدّاد لا يأثر على الصفحة
async function countCampaign(slug, kind, request, env) {
  const ua = request.headers.get('user-agent') || '';
  const platform = /android/i.test(ua) ? 'android' : /iphone|ipad|ipod/i.test(ua) ? 'ios' : 'other';
  try {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/track_campaign`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: slug, p_kind: kind, p_platform: platform }),
    });
    if (!res.ok) console.error('track_campaign', res.status);
  } catch (e) {
    console.error('track_campaign', String(e));
  }
}

function json(data) {
  return new Response(JSON.stringify(data), {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' },
  });
}

function appleAppSiteAssociation(env) {
  return {
    applinks: {
      details: [{ appIDs: [`${env.APPLE_TEAM_ID}.${env.IOS_BUNDLE_ID}`], components: [{ '/': '/ad/*' }, { '/': '/i/*' }] }],
    },
  };
}

// بصمة شهادة توقيع التطبيق من Google Play (Play Console ← سلامة التطبيق)، أكثر من بصمة بفاصلة
function assetLinks(env) {
  const prints = String(env.ANDROID_SHA256 || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!prints.length) return [];
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: env.ANDROID_PACKAGE, sha256_cert_fingerprints: prints },
    },
  ];
}

async function rest(env, path) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: env.SUPABASE_KEY, Accept: 'application/json' },
    cf: { cacheTtl: 60, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const mediaUrl = (env, path) =>
  `${env.SUPABASE_URL}/storage/v1/object/public/ad-media/${path.split('/').map(encodeURIComponent).join('/')}`;

function priceText(ad) {
  if (ad.price == null) return 'على السوم';
  return Number(ad.price).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + (SYMBOLS[ad.currency_code] || ad.currency_code);
}

const money = (v, cur) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + (SYMBOLS[cur] || cur);

// «ينتهي اليوم 9:00 م» / «ينتهي بكرة 3:30 م» / «ينتهي السبت 9:00 م» بتوقيت الرياض
function endsText(iso) {
  const tz = 'Asia/Riyadh';
  const end = new Date(iso);
  const day = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
  const time = new Intl.DateTimeFormat('ar-SA-u-nu-latn', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(end);
  const today = day(new Date());
  const tomorrow = day(new Date(Date.now() + 86400000));
  const d = day(end);
  const when = d === today ? 'اليوم' : d === tomorrow ? 'بكرة' : new Intl.DateTimeFormat('ar-SA', { timeZone: tz, weekday: 'long' }).format(end);
  return `ينتهي ${when} ${time}`;
}

function isExpired(ad) {
  return new Date(ad.bumped_at).getTime() < Date.now() - LIFETIME_DAYS * 86400000;
}

function openAppHref(env, id, userAgent) {
  if (/android/i.test(userAgent || '')) {
    const fallback = encodeURIComponent(`${SITE}/ad/${id}`);
    return `intent://ad/${id}#Intent;scheme=${env.APP_SCHEME};package=${env.ANDROID_PACKAGE};S.browser_fallback_url=${fallback};end`;
  }
  return `${env.APP_SCHEME}://ad/${id}`;
}

async function adPage(id, request, env) {
  const select =
    'id,title,price,is_negotiable,currency_code,country_code,quantity,gender,status,is_udhiya,description,bumped_at,' +
    'city:cities(name_ar),breed:breeds(name_ar),category:categories(name_ar,slug),age:age_options(name_ar),' +
    'media:ad_media(storage_path,media_type,sort_order)';
  const auctionSelect = ',sale_type,auction:auctions(current_price,start_price,ends_at,status,bid_count)';
  let ad;
  try {
    let rows;
    try {
      rows = await rest(env, `ads?select=${encodeURIComponent(select + auctionSelect)}&id=eq.${id}`);
    } catch {
      rows = await rest(env, `ads?select=${encodeURIComponent(select)}&id=eq.${id}`); // قبل جداول المزاد
    }
    ad = rows[0];
  } catch {
    return html(shell({ title: 'سوق العز', body: stateBox('تعذّر تحميل الإعلان الآن. حاول بعد قليل.'), noindex: true }), 503, 0);
  }
  if (!ad) {
    return html(
      shell({ title: 'الإعلان غير متاح | سوق العز', body: stateBox('هذا الإعلان لم يعد متاحًا، ربما بيع الحلال أو حُذف الإعلان.'), noindex: true }),
      404,
      60,
    );
  }

  const pageUrl = `${SITE}/ad/${ad.id}`;
  const media = (ad.media || []).slice().sort((a, b) => a.sort_order - b.sort_order);
  const images = media.filter((m) => m.media_type !== 'video').map((m) => mediaUrl(env, m.storage_path));
  const videos = media.filter((m) => m.media_type === 'video').map((m) => mediaUrl(env, m.storage_path));
  const place = [ad.category?.name_ar, ad.breed?.name_ar].filter(Boolean).join(' ');
  const where = ad.city?.name_ar ? `في ${ad.city.name_ar}` : '';
  const price = priceText(ad);
  const summary = [ad.category?.name_ar, ad.breed?.name_ar, ad.city?.name_ar].filter(Boolean).join('، ');
  // السعر ظاهر في العنوان، فالوصف يبدأ بالقسم والسلالة والمدينة
  const description = `${summary ? summary + '. ' : ''}${(ad.description || `${place} للبيع ${where}`).replace(/\s+/g, ' ').trim().slice(0, 140)}`;
  const expired = isExpired(ad);

  // المزاد
  const au = ad.sale_type === 'auction' ? ad.auction : null;
  const auLive = !!au && au.status === 'live' && new Date(au.ends_at).getTime() > Date.now();
  const auPrice = au ? money(au.current_price ?? au.start_price, ad.currency_code) : null;
  const auLabel = au ? (au.current_price != null ? `أعلى سوم ${auPrice}` : `يبدأ من ${auPrice}`) : null;
  const ogTitle = au
    ? auLive
      ? `🔨 مزاد: ${ad.title} · ${auLabel}`
      : `مزاد منتهي: ${ad.title}`
    : `${ad.title} · ${price}`;
  const ogDescription = auLive
    ? `${endsText(au.ends_at)} · ${au.bid_count > 0 ? `${au.bid_count} سوم` : 'كن أول من يسوم'}. ${summary}`
    : description;

  const specs = [
    ['القسم', ad.category?.name_ar],
    ['السلالة', ad.breed?.name_ar],
    ['العمر', ad.age?.name_ar],
    ['الجنس', GENDER[ad.gender]],
    ['العدد', ad.quantity > 1 ? `${ad.quantity} رأس` : ad.quantity === 1 ? 'رأس واحد' : null],
    ['المدينة', ad.city?.name_ar],
    ['للأضحية', ad.is_udhiya ? 'مناسب للأضحية' : null],
    ['رقم الإعلان', String(ad.id)],
  ]
    .filter((r) => r[1])
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
    .join('');

  let gallery;
  if (images.length) {
    const thumbs =
      images.length > 1
        ? `<div class="thumbs">${images
            .map((src, i) => `<button type="button" aria-label="الصورة ${i + 1}" aria-pressed="${i === 0}"><img src="${esc(src)}" alt="" loading="lazy"></button>`)
            .join('')}</div>`
        : '';
    gallery = `<div class="gallery"><img class="main" src="${esc(images[0])}" alt="${esc(ad.title)}">${thumbs}</div>`;
  } else if (videos.length) {
    gallery = `<div class="gallery"><video class="main" src="${esc(videos[0])}" controls playsinline preload="metadata"></video></div>`;
  } else {
    gallery = '<div class="gallery"><div class="main empty">لا توجد صور لهذا الإعلان</div></div>';
  }

  const notice = expired
    ? '<p class="ad-desc"><b>انتهت مدة عرض هذا الإعلان.</b> تصفّح الإعلانات الجديدة في سوق العز.</p>'
    : '';

  const crumbs = [
    ['الرئيسية', `${SITE}/`],
    ['الإعلانات', `${SITE}/ads.html`],
    ad.category && LAND_CATS.includes(ad.category.slug)
      ? [ad.category.name_ar, SITE + landPath(String(ad.country_code || 'sa').toLowerCase(), ad.category.slug)]
      : ad.category
        ? [ad.category.name_ar, `${SITE}/ads.html?cat=${ad.category.slug}`]
        : null,
    ad.category && ad.breed && LAND_CATS.includes(ad.category.slug)
      ? [ad.breed.name_ar, SITE + landPath(String(ad.country_code || 'sa').toLowerCase(), ad.category.slug, ad.breed.name_ar)]
      : null,
    [ad.title, pageUrl],
  ].filter(Boolean);

  // Product فقط إذا فيه سعر: قوقل تعتبر المنتج بدون عرض سعر خطأ في النتائج المنسّقة
  const hasPrice = au ? (au.current_price ?? au.start_price) != null : ad.price != null;
  const ld = [
    hasPrice && {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: ad.title,
      description: ad.description || description,
      image: images.length ? images : undefined,
      category: ad.category?.name_ar,
      url: pageUrl,
      offers:
        hasPrice
          ? {
              '@type': 'Offer',
              price: Number(au ? au.current_price ?? au.start_price : ad.price),
              priceCurrency: ad.currency_code,
              availability: expired ? 'https://schema.org/Discontinued' : 'https://schema.org/InStock',
              url: pageUrl,
            }
          : undefined,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
    },
  ].filter(Boolean);

  const body = `
  <main class="container">
    <nav class="crumbs" aria-label="مسار الصفحة">${crumbs
      .slice(0, -1)
      .map(([name, item]) => `<a href="${esc(item.replace(SITE, ''))}">${esc(name)}</a>`)
      .join(' <span aria-hidden="true">‹</span> ')}</nav>
    <div class="ad">
      ${gallery}
      <div class="ad-info">
        <h1>${esc(ad.title)}</h1>
        ${
          au
            ? `<div class="auction-box${auLive ? '' : ' ended'}">
          <div class="auction-head"><span class="auction-badge">${auLive ? 'مزاد قائم' : 'انتهى المزاد'}</span>${
            auLive ? `<span class="auction-timer" data-ends="${esc(au.ends_at)}">${esc(endsText(au.ends_at))}</span>` : ''
          }</div>
          <div class="auction-label">${au.current_price != null ? 'أعلى سوم' : 'سعر البداية'}</div>
          <div class="ad-price">${esc(auPrice)}</div>
          <div class="auction-meta">${au.bid_count > 0 ? `${au.bid_count} سوم حتى الآن` : 'ما أحد سام بعد'}</div>
        </div>`
            : `<div class="ad-price">${esc(price)}${ad.price != null && ad.is_negotiable ? '<small>السعر قابل للتفاوض</small>' : ''}</div>`
        }
        <dl class="specs">${specs}</dl>
        ${notice}
        ${ad.description ? `<p class="ad-desc">${esc(ad.description)}</p>` : ''}
        <div class="ad-actions">
          <a class="btn green" href="${esc(openAppHref(env, ad.id, request.headers.get('user-agent')))}">${auLive ? 'سُم الحين من التطبيق' : 'افتح الإعلان في التطبيق'}</a>
          <a class="btn outline" data-store>حمّل التطبيق</a>
        </div>
        <div class="safety"><b>قبل ما تشتري</b>رقم البائع داخل التطبيق. عاين الحلال بنفسك قبل الدفع، ولا تحوّل عربونًا لشخص ما قابلته.</div>
      </div>
    </div>
  </main>
  <script>
    (function () {
      // عداد المزاد
      var t = document.querySelector('.auction-timer');
      if (t) {
        var end = new Date(t.getAttribute('data-ends')).getTime();
        var pad = function (n) { return (n < 10 ? '0' : '') + n; };
        var tick = function () {
          var s = Math.max(0, Math.floor((end - Date.now()) / 1000));
          if (s <= 0) { t.textContent = 'انتهى المزاد'; return; }
          var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
          t.textContent = 'باقي ' + (d ? d + ' يوم ' : '') + pad(h) + ':' + pad(m) + ':' + pad(x);
          setTimeout(tick, 1000);
        };
        tick();
      }
      var main = document.querySelector('.gallery .main');
      document.querySelectorAll('.thumbs button').forEach(function (b, i, all) {
        b.addEventListener('click', function () {
          main.src = b.querySelector('img').src;
          all.forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
          b.setAttribute('aria-pressed', 'true');
        });
      });
    })();
  </script>`;

  return html(
    shell({
      title: `${ad.title} | سوق العز`,
      description: ogDescription,
      canonical: pageUrl,
      ogTitle,
      image: images[0],
      imageAlt: ad.title,
      ogType: 'product',
      jsonLd: ld,
      noindex: expired,
      body,
    }),
    200,
    au ? 60 : 300,
  );
}

// صفحة رابط الدعوة /i/CODE: تحميل التطبيق + الرمز للتسجيل (والتطبيق يفتحها مباشرة إذا كان محمّل)
function invitePage(code, request, env) {
  if (!/^[A-Z2-9]{5}$/.test(code)) {
    return html(shell({ title: 'رابط دعوة غير صحيح | سوق العز', noindex: true, body: stateBox('رابط الدعوة غير صحيح. تقدر تحمّل التطبيق وتسجّل بدون رمز.') }), 404, 300);
  }
  const ua = request.headers.get('user-agent') || '';
  const openHref = /android/i.test(ua)
    ? `intent://i/${code}#Intent;scheme=${env.APP_SCHEME};package=${env.ANDROID_PACKAGE};end`
    : `${env.APP_SCHEME}://i/${code}`;
  const body = `
  <style>
    .inv{max-width:520px;margin:28px auto 40px;text-align:center}
    .inv-hero{background:var(--green,#1F5C45);color:#fff;border-radius:24px;padding:28px 20px}
    .inv-hero .em{font-size:44px}.inv-hero h1{font-size:24px;margin:8px 0}.inv-hero p{opacity:.92;line-height:1.9;margin:0}
    .inv-code{margin:18px auto 6px;display:flex;align-items:center;justify-content:space-between;gap:12px;background:#fff;border:2px dashed #D9D3C7;border-radius:16px;padding:12px 16px}
    .inv-code b{font-size:30px;letter-spacing:6px;direction:ltr}
    .inv-code button{border:0;background:#EEF4F0;color:#1F5C45;font:inherit;font-weight:700;border-radius:10px;padding:8px 14px;cursor:pointer}
    .inv-steps{list-style:none;padding:0;margin:18px 0;display:grid;gap:10px;text-align:right}
    .inv-steps li{background:#fff;border-radius:14px;padding:12px 14px;display:flex;gap:12px;align-items:center}
    .inv-steps span{flex:none;width:30px;height:30px;border-radius:50%;background:#1F5C45;color:#fff;display:grid;place-items:center;font-weight:700}
    .inv-actions{display:grid;gap:12px;justify-items:center;margin-top:8px}
    .inv small{display:block;color:#6B655B;margin-top:14px;line-height:1.8}
  </style>
  <main class="container">
    <div class="inv">
      <div class="inv-hero">
        <div class="em">🤝</div>
        <h1>انضم لسوق العز وإعلانك الأول مميز ⭐</h1>
        <p>بيع واشترِ الغنم والإبل والبقر في كل الخليج، والنشر مجاني.<br>سجّل برمز الدعوة وانشر أول إعلان، وتاخذ <b>تمييز يوم مجاني</b>.</p>
      </div>
      <div class="inv-code"><b>${esc(code)}</b><button type="button" id="copy">نسخ الرمز</button></div>
      <ol class="inv-steps">
        <li><span>1</span><div>حمّل تطبيق سوق العز</div></li>
        <li><span>2</span><div>سجّل برقم جوالك واكتب الرمز <b dir="ltr">${esc(code)}</b> في خانة «رمز الدعوة»</div></li>
        <li><span>3</span><div>انشر أول إعلان، ويتميّز يوم كامل مجانًا ⭐</div></li>
      </ol>
      <div class="inv-actions">
        <a data-store>حمّل التطبيق</a>
        <a class="btn outline sm" href="${esc(openHref)}">عندك التطبيق؟ افتحه</a>
      </div>
      <small>الدعوة للحسابات الجديدة فقط، والمكافأة بعد نشر أول إعلان.</small>
    </div>
  </main>
  <script>
    (function () {
      var b = document.getElementById('copy');
      b.addEventListener('click', function () {
        var done = function () { b.textContent = 'تم النسخ ✓'; };
        if (navigator.clipboard) navigator.clipboard.writeText('${code}').then(done, done); else done();
      });
    })();
  </script>`;
  return html(
    shell({
      title: 'دعوة لسوق العز | إعلانك الأول مميز',
      description: 'سجّل في سوق العز برمز الدعوة وانشر أول إعلان، وتاخذ تمييز يوم مجاني. غنم وإبل وبقر في كل الخليج.',
      ogTitle: 'انضم لسوق العز وإعلانك الأول مميز ⭐',
      noindex: true,
      body,
    }),
    200,
    3600,
  );
}

function stateBox(text) {
  return `<main class="container"><div class="ad-state"><p>${esc(text)}</p><a class="btn outline" href="/ads.html">تصفّح الإعلانات</a></div></main>`;
}

function shell({ title, description, canonical, ogTitle, image, imageAlt, ogType = 'website', jsonLd, noindex, body }) {
  const desc = description || 'سوق العز: غنم وماعز وإبل وأبقار في دول الخليج.';
  const img = image || `${SITE}/assets/og.png`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="theme-color" content="#133A2C">
  ${noindex ? '<meta name="robots" content="noindex">' : ''}
  ${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
  <meta property="og:type" content="${ogType}">
  <meta property="og:site_name" content="سوق العز">
  <meta property="og:locale" content="ar_SA">
  ${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ''}
  <meta property="og:title" content="${esc(ogTitle || title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:image" content="${esc(img)}">
  ${image ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'}
  ${imageAlt ? `<meta property="og:image:alt" content="${esc(imageAlt)}">` : ''}
  <meta name="twitter:card" content="summary_large_image">
  <link rel="apple-touch-icon" href="/assets/icon.png">
  <link rel="icon" href="/assets/favicon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Aref+Ruqaa:wght@700&family=IBM+Plex+Sans+Arabic:wght@400;500;700&family=Noto+Kufi+Arabic:wght@500;700;800&display=swap">
  <link rel="stylesheet" href="/assets/site.css">
  <script src="/assets/config.js"></script>
  ${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=AW-969689903"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', 'AW-969689903');
  </script>
</head>
<body>
  <header class="topbar">
    <div class="container">
      <a class="logo" href="/"><img src="/assets/icon.png" alt=""><span>سوق العز</span></a>
      <nav class="nav" aria-label="القائمة">
        <a href="/">الرئيسية</a>
        <a href="/ads.html">الإعلانات</a>
        <a href="/#how">كيف يشتغل</a>
        <a href="/#faq">أسئلة</a>
      </nav>
      <a class="btn gold sm" data-store>حمّل التطبيق</a>
    </div>
  </header>
  <div class="sadu thin" aria-hidden="true"></div>
${body}
  <div class="sadu thin" aria-hidden="true"></div>
  <footer class="footer">
    <div class="container">
      <div>
        <a class="logo" href="/"><img src="/assets/icon.png" alt=""><span>سوق العز</span></a>
        <p style="margin-top:12px">للتواصل: <span data-contact>…</span></p>
      </div>
      <nav aria-label="روابط">
        <a href="/">الرئيسية</a>
        <a href="/ads.html">الإعلانات</a>
        <a href="/sheep">غنم للبيع</a>
        <a href="/camels">إبل للبيع</a>
        <a href="/goats">ماعز للبيع</a>
        <a href="/cattle">أبقار للبيع</a>
        <a href="/horses">خيل للبيع</a>
        <a href="/terms.html">شروط الاستخدام</a>
        <a href="/privacy.html">سياسة الخصوصية</a>
        <a href="/commission.html">سياسة العمولة</a>
        <a href="/delete-account.html">حذف الحساب</a>
      </nav>
      <p class="small">© سوق العز. التطبيق وسيط عرض، وليس طرفًا في البيع.</p>
    </div>
  </footer>
  <script>window.souqStoreButtons(); window.souqFillContact();</script>
</body>
</html>`;
}

function html(body, status, maxAge) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    },
  });
}

async function sitemap(env) {
  const cutoff = new Date(Date.now() - LIFETIME_DAYS * 86400000).toISOString();
  let rows = [];
  try {
    rows = await rest(
      env,
      `ads?select=id,bumped_at&status=eq.active&blocked_at=is.null&bumped_at=gt.${encodeURIComponent(cutoff)}&order=bumped_at.desc&limit=5000`,
    );
  } catch {
    return new Response('', { status: 503, headers: { 'Retry-After': '300' } });
  }
  let pages = [];
  try {
    pages = await landingSitemapUrls(env);
  } catch {
    pages = [];
  }
  const urls = pages
    .map((u) => `  <url><loc>${esc(u)}</loc><changefreq>daily</changefreq></url>`)
    .concat(rows.map((r) => `  <url><loc>${SITE}/ad/${r.id}</loc><lastmod>${new Date(r.bumped_at).toISOString()}</lastmod></url>`))
    .join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=1800' },
  });
}

// ===================== صفحات الأقسام للبحث (SEO / GEO) =====================
// /sheep ← غنم للبيع في السعودية · /sheep/نعيمي ← سلالة · /sheep/الرياض ← مدينة
// الدول الأخرى بنفس الشكل مع بادئة: /ae/sheep · /kw/camels/الجهراء
const LAND_CATS = ['sheep', 'goats', 'camels', 'cattle', 'horses'];
const LAND_COUNTRIES = {
  sa: { code: 'SA', name: 'السعودية' },
  ae: { code: 'AE', name: 'الإمارات' },
  kw: { code: 'KW', name: 'الكويت' },
  qa: { code: 'QA', name: 'قطر' },
  bh: { code: 'BH', name: 'البحرين' },
  om: { code: 'OM', name: 'عُمان' },
};
const LAND_RE = /^\/(?:(ae|kw|qa|bh|om)\/)?(sheep|goats|camels|cattle|horses)(?:\/([^/]+))?\/?$/;

const slugName = (name) => String(name).trim().replace(/\s+/g, '-');
const nameFromSlug = (slug) => {
  try {
    return decodeURIComponent(slug).replace(/-/g, ' ').trim();
  } catch {
    return null;
  }
};
const landPath = (cc, cat, sub) =>
  `${cc && cc !== 'sa' ? `/${cc}` : ''}/${cat}${sub ? `/${encodeURIComponent(slugName(sub))}` : ''}`;

// «غنم نعيمي للبيع» لكن «العربي الأصيل للبيع» و«عجول تسمين للبيع»
const breedHeading = (catName, breed) => (/^ال|\s/.test(breed) ? breed : `${catName} ${breed}`);

// الحد الزمني مقرّب للساعة: نفس الاستعلام يُخزَّن مؤقتًا بدل ما يتغير كل طلب
function hourCutoff() {
  const t = Date.now() - LIFETIME_DAYS * 86400000;
  return new Date(t - (t % 3600000)).toISOString();
}

async function landingData(env, cc, catSlug) {
  const country = LAND_COUNTRIES[cc];
  const cats = await rest(env, `categories?select=id,slug,name_ar,allows_udhiya&slug=eq.${catSlug}&is_active=eq.true`).catch(() =>
    rest(env, `categories?select=id,slug,name_ar&slug=eq.${catSlug}&is_active=eq.true`),
  );
  const cat = cats[0];
  if (!cat) return null;
  const [breeds, cities, rows] = await Promise.all([
    rest(env, `breeds?select=id,name_ar&category_id=eq.${cat.id}&is_active=eq.true&order=sort_order`),
    rest(env, `cities?select=id,name_ar&country_code=eq.${country.code}&is_active=eq.true&order=sort_order`),
    rest(
      env,
      `ads?select=breed_id,city_id&status=eq.active&blocked_at=is.null&bumped_at=gt.${encodeURIComponent(hourCutoff())}` +
        `&country_code=eq.${country.code}&category_id=eq.${cat.id}&limit=5000`,
    ),
  ]);
  const byBreed = new Map();
  const byCity = new Map();
  for (const r of rows) {
    if (r.breed_id) byBreed.set(r.breed_id, (byBreed.get(r.breed_id) || 0) + 1);
    if (r.city_id) byCity.set(r.city_id, (byCity.get(r.city_id) || 0) + 1);
  }
  return { country, cat, breeds, cities, total: rows.length, byBreed, byCity };
}

async function landingAds(env, d, filter) {
  const select =
    'id,title,price,currency_code,bumped_at,is_udhiya,city:cities(name_ar),media:ad_media(storage_path,media_type,sort_order)';
  return rest(
    env,
    `ads?select=${encodeURIComponent(select)}&status=eq.active&blocked_at=is.null&bumped_at=gt.${encodeURIComponent(hourCutoff())}` +
      `&country_code=eq.${d.country.code}&category_id=eq.${d.cat.id}${filter}&order=bumped_at.desc&limit=12`,
  );
}

function agoText(iso) {
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return 'قبل دقائق';
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'قبل ساعة' : h === 2 ? 'قبل ساعتين' : `قبل ${h} ساعات`;
  const days = Math.round(h / 24);
  return days === 1 ? 'أمس' : days === 2 ? 'قبل يومين' : `قبل ${days} يومًا`;
}

function adCardHtml(env, ad) {
  const media = (ad.media || []).filter((m) => m.media_type !== 'video').sort((a, b) => a.sort_order - b.sort_order);
  const img = media.length ? `<img src="${esc(mediaUrl(env, media[0].storage_path))}" alt="${esc(ad.title)}" loading="lazy" decoding="async">` : '';
  return `<a class="ad-card" href="/ad/${ad.id}"><div class="ad-card-pic">${img}${ad.is_udhiya ? '<span class="ad-card-tag">للأضحية</span>' : ''}</div>
  <div class="ad-card-body"><h3>${esc(ad.title)}</h3><div class="ad-card-price">${esc(priceText(ad))}</div>
  <div class="ad-card-meta"><span>${esc(ad.city?.name_ar || '')}</span><span>${esc(agoText(ad.bumped_at))}</span></div></div></a>`;
}

const chipsHtml = (items) =>
  items.length ? `<div class="chips">${items.map(([label, href, n]) => `<a class="chip" href="${esc(href)}">${esc(label)}${n ? ` <b>${n}</b>` : ''}</a>`).join('')}</div>` : '';

async function landingPage(cc, catSlug, sub, env) {
  cc = cc || 'sa';
  let d;
  try {
    d = await landingData(env, cc, catSlug);
  } catch {
    return html(shell({ title: 'سوق العز', body: stateBox('تعذّر تحميل الإعلانات الآن. حاول بعد قليل.'), noindex: true }), 503, 0);
  }
  if (!d) return html(shell({ title: 'الصفحة غير موجودة | سوق العز', body: stateBox('ما لقينا هذي الصفحة.'), noindex: true }), 404, 300);
  const { country, cat } = d;
  const where = `في ${country.name}`;

  // صفحة سلالة أو مدينة
  let breed = null;
  let city = null;
  if (sub) {
    const name = nameFromSlug(sub);
    breed = d.breeds.find((b) => b.name_ar === name) || null;
    if (!breed) city = d.cities.find((c) => c.name_ar === name) || null;
    if (!breed && !city) return html(shell({ title: 'الصفحة غير موجودة | سوق العز', body: stateBox('ما لقينا هذي الصفحة.'), noindex: true }), 404, 300);
  }

  const count = breed ? d.byBreed.get(breed.id) || 0 : city ? d.byCity.get(city.id) || 0 : d.total;
  const heading = breed
    ? `${breedHeading(cat.name_ar, breed.name_ar)} للبيع ${where}`
    : city
      ? `${cat.name_ar} للبيع في ${city.name_ar}`
      : `${cat.name_ar} للبيع ${where}`;
  const canonical = SITE + landPath(cc, catSlug, breed?.name_ar || city?.name_ar);
  const catUrl = landPath(cc, catSlug);

  let ads = [];
  try {
    ads = await landingAds(env, d, breed ? `&breed_id=eq.${breed.id}` : city ? `&city_id=eq.${city.id}` : '');
  } catch {
    ads = [];
  }

  const breedChips = d.breeds
    .map((b) => [b.name_ar, landPath(cc, catSlug, b.name_ar), d.byBreed.get(b.id) || 0])
    .filter(([, , n]) => n > 0 || !d.total)
    .filter(([label]) => label !== breed?.name_ar);
  const cityChips = d.cities
    .map((c) => [c.name_ar, landPath(cc, catSlug, c.name_ar), d.byCity.get(c.id) || 0])
    .filter(([, , n]) => n > 0)
    .filter(([label]) => label !== city?.name_ar)
    .sort((a, b) => b[2] - a[2])
    .slice(0, 16);
  const otherCountries = Object.entries(LAND_COUNTRIES)
    .filter(([k]) => k !== cc)
    .map(([k, c]) => [c.name, landPath(k, catSlug), 0]);

  const browseHref = `/ads.html?cat=${catSlug}`;
  const intro = breed
    ? `إعلانات ${breedHeading(cat.name_ar, breed.name_ar)} المعروضة للبيع ${where}، من أصحابها مباشرة مع الصور والعمر والمدينة.`
    : city
      ? `إعلانات ${cat.name_ar} المعروضة للبيع في ${city.name_ar}، من أصحابها مباشرة مع الصور والسلالة والعمر.`
      : `${d.breeds.slice(0, 4).map((b) => b.name_ar).join(' و')} وغيرها، من أصحابها مباشرة. التصفح مجاني والتواصل مع البائع من التطبيق.`;
  const liveText = count
    ? `${count} ${count === 1 ? 'إعلان معروض' : count === 2 ? 'إعلانان معروضان' : 'إعلان معروض'} الآن`
    : 'ما فيه إعلانات معروضة الآن';

  const faq = [
    ['كيف أتواصل مع البائع؟', 'افتح الإعلان في تطبيق سوق العز، وتلقى زر الاتصال وواتساب. التواصل مع البائع مجاني.'],
    ['هل سوق العز مجاني؟', 'نعم. التصفح ونشر الإعلانات والتواصل مجانية، والعمولة الوحيدة 1% يدفعها البائع بعد إتمام البيع.'],
    cat.allows_udhiya !== false
      ? [`هل ألقى ${cat.name_ar} مناسبة للأضحية؟`, 'نعم، فيه فلتر «للأضحية» في التطبيق يعرض الإعلانات اللي حدّد أصحابها إنها مناسبة للأضحية.']
      : null,
    ['كيف أحمي نفسي عند الشراء؟', 'عاين الحلال بنفسك قبل الدفع، ولا تحوّل عربونًا لشخص ما قابلته. وإذا شككت في إعلان، بلّغ عنه من داخل التطبيق.'],
    [`عندي ${cat.name_ar} للبيع، كيف أعرضها؟`, 'حمّل تطبيق سوق العز وسجّل برقم جوالك، ثم أضف إعلانك بالصور والسلالة والمدينة. النشر مجاني.'],
  ].filter(Boolean);

  const crumbs = [
    ['الرئيسية', `${SITE}/`],
    [`${cat.name_ar} ${where}`, SITE + catUrl],
    breed || city ? [heading, canonical] : null,
  ].filter(Boolean);

  const ld = [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: heading,
      url: canonical,
      inLanguage: 'ar',
      isPartOf: { '@id': `${SITE}/#site` },
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: ads.length,
        itemListElement: ads.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/ad/${a.id}`, name: a.title })),
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  ];

  const body = `
  <div class="page-head browse-head">
    <div class="container">
      <nav class="crumbs land-crumbs" aria-label="مسار الصفحة">${crumbs
        .slice(0, -1)
        .map(([name, item]) => `<a href="${esc(item.replace(SITE, '') || '/')}">${esc(name)}</a>`)
        .join(' <span aria-hidden="true">‹</span> ')}</nav>
      <h1>${esc(heading)}</h1>
      <p>${esc(intro)}</p>
      <span class="live-count">${esc(liveText)}</span>
    </div>
  </div>
  <div class="sadu thin" aria-hidden="true"></div>
  <main class="container browse land">
    ${breedChips.length ? `<h2 class="land-sub">${breed ? `سلالات ${esc(cat.name_ar)} ثانية` : 'حسب السلالة'}</h2>${chipsHtml(breedChips)}` : ''}
    ${cityChips.length ? `<h2 class="land-sub">حسب المدينة</h2>${chipsHtml(cityChips)}` : ''}
    ${
      ads.length
        ? `<div class="ads-grid">${ads.map((a) => adCardHtml(env, a)).join('')}</div>`
        : `<p class="land-empty">ما فيه إعلانات ${esc(breed ? breed.name_ar : cat.name_ar)} معروضة ${city ? `في ${esc(city.name_ar)}` : esc(where)} الحين. تصفّح ${esc(cat.name_ar)} في مدن ثانية، أو حمّل التطبيق وفعّل التنبيهات.</p>`
    }
    <div class="browse-more"><a class="btn green" href="${esc(breed || city ? catUrl : browseHref)}">${
      breed || city ? `كل إعلانات ${esc(cat.name_ar)} ${esc(where)}` : `تصفّح كل إعلانات ${esc(cat.name_ar)}${d.total ? ` (${d.total})` : ''}`
    }</a></div>
    <section class="land-text">
      <h2>عن ${esc(heading)} في سوق العز</h2>
      <p>سوق العز تطبيق إعلانات للحلال في دول الخليج. تقدر تتصفح إعلانات ${esc(cat.name_ar)} ${esc(where)} وتفلتر حسب السلالة والمدينة والعمر. كل إعلان فيه صور الحلال وتفاصيله، والتواصل مع صاحبه مباشرة بالاتصال أو واتساب من داخل التطبيق، بدون وسيط في البيع أو الدفع.</p>
      <h2>أسئلة شائعة</h2>
      ${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
      <h2>${esc(cat.name_ar)} في دول الخليج الثانية</h2>
      ${chipsHtml(otherCountries)}
    </section>
  </main>`;

  return html(
    shell({
      title: `${heading} | سوق العز`,
      description: `${liveText}. ${intro}`.slice(0, 160),
      canonical,
      jsonLd: ld,
      noindex: (breed || city || cc !== 'sa') && !count,
      body,
    }),
    200,
    600,
  );
}

// روابط صفحات الأقسام اللي فيها إعلانات (لخريطة الموقع)
async function landingSitemapUrls(env) {
  const [cats, breeds, cities, rows] = await Promise.all([
    rest(env, 'categories?select=id,slug&is_active=eq.true'),
    rest(env, 'breeds?select=id,name_ar,category_id&is_active=eq.true'),
    rest(env, 'cities?select=id,name_ar&is_active=eq.true'),
    rest(
      env,
      `ads?select=category_id,breed_id,city_id,country_code&status=eq.active&blocked_at=is.null&bumped_at=gt.${encodeURIComponent(hourCutoff())}&limit=10000`,
    ),
  ]);
  const catSlug = new Map(cats.filter((c) => LAND_CATS.includes(c.slug)).map((c) => [c.id, c.slug]));
  const breedName = new Map(breeds.map((b) => [b.id, b.name_ar]));
  const cityName = new Map(cities.map((c) => [c.id, c.name_ar]));
  const ccOf = Object.fromEntries(Object.entries(LAND_COUNTRIES).map(([k, v]) => [v.code, k]));
  const urls = new Set(LAND_CATS.map((s) => SITE + landPath('sa', s)));
  for (const r of rows) {
    const slug = catSlug.get(r.category_id);
    const cc = ccOf[r.country_code];
    if (!slug || !cc) continue;
    urls.add(SITE + landPath(cc, slug));
    if (breedName.has(r.breed_id)) urls.add(SITE + landPath(cc, slug, breedName.get(r.breed_id)));
    if (cityName.has(r.city_id)) urls.add(SITE + landPath(cc, slug, cityName.get(r.city_id)));
  }
  return [...urls];
}
