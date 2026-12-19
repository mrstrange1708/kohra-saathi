import { Link } from 'react-router-dom';

/** Landing: lead with what the driver actually hears, then the two ways in (owner account) and the proof. */
export default function Home() {
  return (
    <main className="home">
      <div className="fogLayers" aria-hidden><i /><i /><i /></div>
      <header className="brand"><span lang="hi">कोहरा साथी</span> Kohra Saathi</header>

      <section className="hero">
        <p className="heard" lang="hi">“आगे 15 किलोमीटर पर बहुत घना कोहरा है। Shri Ganga Yatri Dhaba पर रुक जाइए।”</p>
        <p className="heardWhen">What the driver heard at 11:02 pm on 8 Jan 2026, 15 km before the fog on the Delhi–Lucknow highway.</p>
        <h1>A fog co-driver for India's truck drivers.</h1>
        <p className="lede">It warns the driver before dense fog, in his own language. It asks the owner for permission to stop. It guides him to a real dhaba and tells him when it's safe to drive again. He never has to touch the phone while the truck is moving.</p>
        <div className="ctas">
          <Link className="cta" to="/owner?signup=1">Create a fleet account</Link>
          <Link className="cta ghostCta" to="/owner">Sign in</Link>
        </div>
        <p className="note">Drivers don't sign up. The owner sends each driver a link from the dashboard.</p>
      </section>

      <div className="tape" aria-hidden />

      <section className="why">
        <p className="fact"><strong>15,115 people</strong> died in fog and mist crashes on India's roads in 2024.</p>
        <p className="src">MoRTH, Road Accidents in India 2024, Table 3.8. A fog crash is about 29% deadlier than one in clear weather.</p>
      </section>

      <section className="how">
        <h2>How a fog night goes</h2>
        <ol>
          <li><span><b>It sees the fog first.</b> Every 10 minutes it checks each 5 km of the route for the time the truck will get there.</span></li>
          <li><span><b>It asks the owner.</b> "Allow the stop?" One tap, and the driver hears that his owner said stop, the delay is fine.</span></li>
          <li><span><b>It finds a real dhaba</b> before the fog and confirms the stop when the truck rolls in. No tap, or he just says "ruk gaya".</span></li>
          <li><span><b>It says go only when it's sure.</b> Two clear readings in a row, then "ab chal sakte ho".</span></li>
        </ol>
      </section>

      <section className="honest">
        <h2>Every number says where it came from</h2>
        <dl>
          <dt>Measured</dt><dd>An airport visibility sensor nearby. Always wins.</dd>
          <dt>Official</dt><dd>An IMD highway fog warning. Only makes a warning stronger.</dd>
          <dt>Estimate</dt><dd>A weather model forecast. Used when nothing better exists.</dd>
        </dl>
        <p>When it doesn't know, it says so. It never says "all clear".</p>
      </section>

      <footer className="foot">
        <span>Made for AWS Winter Hacks 2026</span>
        <a href="https://github.com/mrstrange1708/kohra-saathi">Source on GitHub</a>
      </footer>
    </main>
  );
}
