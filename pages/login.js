import { useState, useRef } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { supabase } from '../lib/supabaseClient';

const POLICIES = [
  ['Confidentiality & Non-Disclosure', 'You agree that all member directories, attendance logs, voting ballots, and internal organization materials accessible via CECTRACK are strictly confidential.'],
  ['Personal Data Protection (No Sharing)', 'You must not screenshot, scrape, share, or disclose any personal details (names, student IDs, contact numbers, or emails) of fellow students or officers with external parties.'],
  ['Digital ID & QR Code Security', "Your Digital ID and generated QR code are strictly personal. Sharing or presenting another student's QR code for proxy attendance is considered a violation."],
  ['Account Integrity & Accountability', 'You are solely responsible for activities occurring under your credentials. Any deliberate breach may result in suspension of portal access and disciplinary review.'],
];

function KrakenEmblem() {
  const [cleanSrc, setCleanSrc] = useState('/kraken-logo.png');
  const processedRef = useRef(false);

  const stripBlueBackground = (imgEl) => {
    if (processedRef.current) return;
    try {
      const w = imgEl.naturalWidth;
      const h = imgEl.naturalHeight;
      if (!w || !h) return;

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imgEl, 0, 0, w, h);

      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      const visited = new Uint8Array(w * h);

      const isOuterBlue = (idx) => {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const isWhiteBorder = r > 210 && g > 210 && b > 210;
        if (isWhiteBorder) return false;
        return b - r > 30 && b > 95;
      };

      const stack = [];
      for (let x = 0; x < w; x++) {
        stack.push(x, (h - 1) * w + x);
      }
      for (let y = 0; y < h; y++) {
        stack.push(y * w, y * w + (w - 1));
      }

      while (stack.length > 0) {
        const pos = stack.pop();
        if (visited[pos]) continue;
        visited[pos] = 1;

        const idx = pos * 4;
        if (!isOuterBlue(idx)) continue;

        data[idx + 3] = 0;

        const x = pos % w;
        const y = (pos - x) / w;
        if (x > 0 && !visited[pos - 1]) stack.push(pos - 1);
        if (x < w - 1 && !visited[pos + 1]) stack.push(pos + 1);
        if (y > 0 && !visited[pos - w]) stack.push(pos - w);
        if (y < h - 1 && !visited[pos + w]) stack.push(pos + w);
      }

      ctx.putImageData(imgData, 0, 0);
      processedRef.current = true;
      setCleanSrc(canvas.toDataURL('image/png'));
    } catch (e) {
      processedRef.current = true;
    }
  };

  return (
    <img
      src={cleanSrc}
      alt="Organization Emblem"
      onLoad={(e) => stripBlueBackground(e.currentTarget)}
      onError={(e) => {
        if (!e.currentTarget.dataset.triedJpg) {
          e.currentTarget.dataset.triedJpg = 'true';
          setCleanSrc('/kraken-logo.jpg');
        } else if (!e.currentTarget.dataset.triedAlt) {
          e.currentTarget.dataset.triedAlt = 'true';
          setCleanSrc('/octopus-logo.png');
        } else {
          e.currentTarget.style.display = 'none';
        }
      }}
    />
  );
}

export default function Login() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [hasAgreedTerms, setHasAgreedTerms] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    setIsSuccess(false);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    try {
      if (!supabase) {
        throw new Error('Database connection failed. Please check your internet connection.');
      }

      const { data: directProfile, error: fetchErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (fetchErr) {
        console.error('Error fetching user profile:', fetchErr);
      }

      if (!directProfile) {
        throw new Error('Invalid email or password.');
      }

      if (directProfile.status && directProfile.status !== 'Active') {
        throw new Error('Your account is currently inactive. Please contact the administrator.');
      }

      let authenticatedProfile = null;

      const isDefaultAccount =
        directProfile.must_change_password === true ||
        !directProfile.password ||
        directProfile.password.trim() === directProfile.school_id?.trim();

      const enteredDefaultSchoolId =
        directProfile.school_id &&
        cleanPassword.toLowerCase() === directProfile.school_id.trim().toLowerCase();

      if (enteredDefaultSchoolId) {
        if (!isDefaultAccount) {
          throw new Error('You have already set a new password. Please log in using your new password instead of your Student ID.');
        } else {
          authenticatedProfile = directProfile;
        }
      }

      if (!authenticatedProfile) {
        if (directProfile.password && directProfile.password.trim() === cleanPassword) {
          authenticatedProfile = directProfile;
        }

        if (!authenticatedProfile) {
          try {
            const { data: rpcData, error: rpcErr } = await supabase.rpc('check_profile_login', {
              user_email: cleanEmail,
              input_password: cleanPassword,
            });

            if (!rpcErr && rpcData) {
              authenticatedProfile = rpcData;
            }
          } catch (rpcException) {
            console.warn('RPC check bypassed:', rpcException);
          }
        }
      }

      if (!authenticatedProfile) {
        throw new Error('Invalid email or password.');
      }

      const userRole = authenticatedProfile.role || 'student';
      sessionStorage.setItem('cec_role', userRole);
      sessionStorage.setItem('cec_user_email', authenticatedProfile.email);
      sessionStorage.setItem('cec_school_id', authenticatedProfile.school_id || '');
      sessionStorage.setItem('cec_full_name', authenticatedProfile.full_name || '');
      sessionStorage.setItem('cec_can_scan', authenticatedProfile.can_scan ? 'true' : 'false');
      localStorage.setItem('cec_last_active_time', Date.now().toString());

      if (userRole === 'developer' || authenticatedProfile.email === 'developer@gmail.com') {
        sessionStorage.setItem('cec_developer_session', 'developer@gmail.com');
        sessionStorage.setItem('cec_dev_active', 'authorized_developer');
        router.push('/developer');
      } else if (userRole === 'admin') {
        router.push('/admin');
      } else if (authenticatedProfile.must_change_password) {
        router.push('/update-password');
      } else if (userRole === 'staff') {
        router.push('/admin');
      } else {
        setHasAgreedTerms(false);
        setShowPrivacyModal(true);
      }
    } catch (err) {
      setMessage(err.message || 'Invalid credentials.');
      setIsSuccess(false);
    } finally {
      setLoading(false);
    }
  };

  const handleAgreePrivacy = () => {
    if (!hasAgreedTerms) return;
    setShowPrivacyModal(false);
    router.push('/dashboard');
  };

  return (
    <div className="lg-split">
      <Head>
        <title>Login • CEC TRACK</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Figtree:wght@500;600;700;800&display=swap" rel="stylesheet" />
      </Head>

      <style jsx global>{`
        :root{--g9:#04261a;--g8:#064e3b;--g7:#047857;--g6:#059669;--g5:#10b981;--g1:#d1fae5;--g0:#ecfdf5;--ink:#0b2a1e;--mut:#56705f;--line:#cfe5d8;--gold:#eab308}
        *{box-sizing:border-box}
        html,body{margin:0;padding:0;width:100%;min-height:100vh;background:#ffffff;overflow-x:hidden}
        button{font-family:inherit}
        :focus-visible{outline:3px solid var(--g5);outline-offset:2px}

        .lg-split{min-height:100vh;width:100%;display:grid;grid-template-columns:1fr 1fr;font-family:'Figtree',system-ui,sans-serif;color:var(--ink);background:#ffffff}

        .lg-left{background:radial-gradient(620px 380px at 15% 10%,rgba(16,185,129,.18),transparent 65%),linear-gradient(165deg,#063b2b 0%,#04261a 100%);color:#ffffff;padding:48px 56px;display:flex;flex-direction:column;justify-content:center;border-right:3px solid var(--gold);position:relative;overflow:hidden}
        .lg-left::after{content:'';position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.05) 1px,transparent 1px);background-size:24px 24px;pointer-events:none}
        .lg-li{position:relative;z-index:1;max-width:440px;width:100%;margin:0 auto}
        .lg-emblems{display:flex;align-items:center;gap:16px;margin-bottom:26px;flex-wrap:wrap}
        .lg-emblem{width:96px;height:96px;border-radius:50%;background:#ffffff;padding:7px;box-shadow:0 0 0 4px rgba(255,255,255,.15),0 14px 30px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0}
        .lg-emblem img{width:100%;height:100%;object-fit:contain;border-radius:50%}
        .lg-emblem span{display:none;font-weight:800;color:var(--g7);font-size:1.15rem}
        .lg-eyebrow{font-size:.86rem;font-weight:700;color:#6ee7b7;letter-spacing:.02em;margin-bottom:8px}
        .lg-left h2{font-family:'Bricolage Grotesque','Figtree',sans-serif;font-size:clamp(2rem,3.4vw,2.75rem);font-weight:800;letter-spacing:-.03em;line-height:1.12;margin:0 0 14px;color:#ffffff}
        .lg-left p{margin:0 0 44px;font-size:.96rem;line-height:1.65;color:#cbd5e1;font-weight:500}
        .lg-notice{display:flex;align-items:flex-start;gap:14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:16px 18px}
        .lg-ni{width:34px;height:34px;border-radius:10px;background:rgba(234,179,8,.16);color:#facc15;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}
        .lg-notice b{display:block;font-size:.9rem;font-weight:800;color:#ffffff;margin-bottom:3px}
        .lg-notice small{display:block;font-size:.82rem;color:#cbd5e1;line-height:1.45;font-weight:500}

        .lg-right{background:#ffffff;padding:40px 28px;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh}
        .lg-box{width:100%;max-width:390px;animation:lg-rise .5s both}
        @keyframes lg-rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
        .lg-head{text-align:center;margin-bottom:28px}
        .lg-brand{display:inline-flex;align-items:center;justify-content:center;gap:12px;margin-bottom:14px}
        .lg-bicon{width:54px;height:54px;border-radius:16px;background:#ffffff;border:1.5px solid var(--line);padding:4px;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 20px rgba(6,78,59,.12);overflow:hidden;flex-shrink:0}
        .lg-bicon img{width:100%;height:100%;object-fit:contain;border-radius:50%}
        .lg-brand b{font-family:'Bricolage Grotesque','Figtree',sans-serif;font-size:1.6rem;font-weight:800;letter-spacing:-.03em;color:var(--g8)}
        .lg-head h1{font-family:'Bricolage Grotesque','Figtree',sans-serif;font-size:1.35rem;font-weight:800;margin:0 0 4px;color:var(--g7)}
        .lg-head p{margin:0;font-size:.88rem;color:var(--mut);font-weight:600}

        .lg-form{display:flex;flex-direction:column;gap:16px}
        .lg-l{display:block;font-size:.84rem;font-weight:700;color:#2f4d3e;margin-bottom:6px}
        .lg-iw{position:relative}
        .lg-ic{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:#78a38c;display:flex;pointer-events:none}
        .lg-in{width:100%;padding:13px 14px 13px 44px;border-radius:12px;border:1.5px solid var(--line);font-size:.95rem;font-family:inherit;font-weight:600;color:var(--ink);background:#f4f9f6;outline:0;transition:border-color .2s,box-shadow .2s,background .2s}
        .lg-in:focus{border-color:var(--g5);background:#ffffff;box-shadow:0 0 0 4px rgba(16,185,129,.16)}
        .lg-tg{position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;color:var(--g7);font-weight:800;font-size:.82rem;cursor:pointer;padding:8px 10px;border-radius:8px}
        .lg-tg:hover{background:var(--g0)}
        .lg-fp{text-align:right;margin-top:-6px}
        .lg-fp a{color:var(--g7);font-weight:800;font-size:.84rem;text-decoration:none}
        .lg-fp a:hover{text-decoration:underline}
        .lg-btn{width:100%;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:14px;border:0;border-radius:12px;background:linear-gradient(135deg,var(--g5),var(--g7));color:#ffffff;font-size:.96rem;font-weight:800;letter-spacing:.02em;cursor:pointer;box-shadow:0 8px 20px rgba(5,150,105,.28);transition:transform .2s,box-shadow .2s}
        .lg-btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 12px 26px rgba(5,150,105,.36)}
        .lg-btn:disabled{opacity:.55;cursor:not-allowed;box-shadow:none}
        .lg-btn.alt{background:#ffffff;color:var(--g8);border:1.5px solid var(--line);box-shadow:none;font-weight:700;padding:12px}
        .lg-btn.alt:hover{background:var(--g0);box-shadow:none;transform:none}
        .lg-n{margin-top:16px;font-size:.86rem;font-weight:700;line-height:1.45;padding:12px 14px;border-radius:12px;border:1px solid}
        .lg-n.ok{color:#047857;background:var(--g0);border-color:#b7ecd3}
        .lg-n.er{color:#b91c1c;background:#fef2f2;border-color:#fecaca}
        .lg-back{display:flex;justify-content:center;margin-top:22px}
        .lg-back a{display:inline-flex;align-items:center;gap:5px;color:var(--mut);font-weight:700;font-size:.86rem;text-decoration:none}
        .lg-back a:hover{color:var(--g7)}

        .lg-ov{position:fixed;inset:0;z-index:100;background:rgba(4,38,26,.55);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;animation:lg-fade .25s both}
        @keyframes lg-fade{from{opacity:0}to{opacity:1}}
        .lg-md{width:100%;max-width:560px;max-height:92vh;overflow-y:auto;background:#ffffff;border-radius:28px;padding:24px;display:flex;flex-direction:column;gap:18px;box-shadow:0 30px 70px rgba(0,0,0,.35);animation:lg-rise .35s both}
        .lg-mh{display:flex;align-items:center;gap:14px;border-bottom:1px solid #e6f1ea;padding-bottom:16px}
        .lg-mi{width:46px;height:46px;border-radius:15px;background:linear-gradient(135deg,var(--g5),var(--g7));color:#ffffff;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 8px 18px rgba(5,150,105,.3)}
        .lg-mh h3{margin:0;font-family:'Bricolage Grotesque',sans-serif;font-size:1.3rem;font-weight:800;color:var(--g8)}
        .lg-mh small{font-size:.8rem;font-weight:700;color:var(--g6)}
        .lg-pl{display:flex;flex-direction:column;gap:14px}
        .lg-p{display:flex;gap:12px;align-items:flex-start}
        .lg-p i{width:26px;height:26px;border-radius:50%;background:var(--g1);color:var(--g7);font-style:normal;font-weight:800;font-size:.8rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}
        .lg-p h4{margin:0 0 3px;font-size:.92rem;font-weight:800;color:var(--ink)}
        .lg-p p{margin:0;font-size:.82rem;color:var(--mut);line-height:1.5}
        .lg-ag{display:flex;align-items:center;gap:12px;background:var(--g0);border:1px solid #b7ecd3;border-radius:16px;padding:13px 14px;cursor:pointer}
        .lg-ag input{width:19px;height:19px;accent-color:var(--g7);cursor:pointer;flex-shrink:0}
        .lg-ag span{font-size:.84rem;font-weight:700;color:var(--ink);line-height:1.4;user-select:none}
        .lg-ma{display:flex;flex-direction:column;gap:8px}

        @media(max-width:860px){
          .lg-split{grid-template-columns:1fr}
          .lg-left{display:none}
          .lg-right{min-height:100vh;padding:28px 20px;justify-content:center}
          .lg-md{padding:20px 16px}
        }
        @media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
      `}</style>

      <div className="lg-left">
        <div className="lg-li">
          <div className="lg-emblems">
            <div className="lg-emblem">
              <img
                src="/logo.png"
                alt="CEC Logo"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'block';
                }}
              />
              <span>CEC</span>
            </div>

            <div className="lg-emblem">
              <KrakenEmblem />
            </div>
          </div>

          <div className="lg-eyebrow">DOrSU • Cateel Extension Campus</div>
          <h2>Campus Attendance &amp; ID Portal</h2>
          <p>Monitor official event attendance, verify compliance records, and access your scannable Digital ID in real time.</p>

          <div className="lg-notice">
            <span className="lg-ni">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </span>
            <div>
              <b>Real-Time QR Verification</b>
              <small>Present your Digital ID badge at official campus assemblies and events for instant check-in.</small>
            </div>
          </div>
        </div>
      </div>

      <div className="lg-right">
        <div className="lg-box">
          <div className="lg-head">
            <div className="lg-brand">
              <span className="lg-bicon">
                <img
                  src="/csc-logo.png"
                  alt="Cateel Student Council Logo"
                  onError={(e) => {
                    if (!e.currentTarget.dataset.triedJpg) {
                      e.currentTarget.dataset.triedJpg = 'true';
                      e.currentTarget.src = '/csc-logo.jpg';
                    } else {
                      e.currentTarget.src = '/logo.png';
                    }
                  }}
                />
              </span>
              <b>CECTRACK</b>
            </div>
            <h1>Welcome to CECTRACK</h1>
            <p>Enter your credentials to access your portal.</p>
          </div>

          <form className="lg-form" onSubmit={handleLogin}>
            <div>
              <label className="lg-l" htmlFor="lg-email">Email address</label>
              <div className="lg-iw">
                <span className="lg-ic">
                  <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                </span>
                <input id="lg-email" className="lg-in" type="email" placeholder="juandelacruz@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
            </div>

            <div>
              <label className="lg-l" htmlFor="lg-pass">Password</label>
              <div className="lg-iw">
                <span className="lg-ic">
                  <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </span>
                <input id="lg-pass" className="lg-in" style={{ paddingRight: 70 }} type={showPassword ? 'text' : 'password'} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" className="lg-tg" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button>
              </div>
            </div>

            <div className="lg-fp"><Link href="/forgot-password">Forgot password?</Link></div>

            <button type="submit" className="lg-btn" disabled={loading}>{loading ? 'Authenticating...' : 'LOG IN'}</button>
          </form>

          {message && <div className={`lg-n ${isSuccess ? 'ok' : 'er'}`}>{message}</div>}

          <div className="lg-back">
            <Link href="/">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
              Back to home
            </Link>
          </div>
        </div>
      </div>

      {showPrivacyModal && (
        <div className="lg-ov">
          <div className="lg-md" role="dialog" aria-modal="true" aria-label="Data Privacy Notice">
            <div className="lg-mh">
              <div className="lg-mi">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>
              </div>
              <div>
                <h3>Data Privacy Notice</h3>
                <small>RA 10173 compliance • Official policy</small>
              </div>
            </div>

            <div className="lg-pl">
              {POLICIES.map(([t, d], i) => (
                <div className="lg-p" key={t}>
                  <i>{i + 1}</i>
                  <div><h4>{t}</h4><p>{d}</p></div>
                </div>
              ))}
            </div>

            <label className="lg-ag">
              <input type="checkbox" checked={hasAgreedTerms} onChange={(e) => setHasAgreedTerms(e.target.checked)} />
              <span>I have read, understood, and agree to abide by the Data Privacy and Non-Disclosure Policy.</span>
            </label>

            <div className="lg-ma">
              <button type="button" className="lg-btn" onClick={handleAgreePrivacy} disabled={!hasAgreedTerms}>✓ Agree &amp; enter portal</button>
              <button type="button" className="lg-btn alt" onClick={() => { setShowPrivacyModal(false); setHasAgreedTerms(false); }}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export async function getServerSideProps() {
  return { props: {} };
}
