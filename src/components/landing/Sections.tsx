import React from 'react';
import type { Faq, PublicPage } from '../../shared/publicPages';

/** The written part of a page: a heading, a short answer, then the detail. */
export function Sections({ sections }: { sections: NonNullable<PublicPage['sections']> }) {
  return (
    <div className="lp-w lp-prose">
      {sections.map((s) => (
        <section key={s.h2}>
          <h2 className="lp-title">{s.h2}</h2>
          <div>
            <p>{s.text}</p>
            {s.items && <ul>{s.items.map((t) => <li key={t}>{t}</li>)}</ul>}
            {s.link && <a href={s.link[0]}>{s.link[1]}</a>}
          </div>
        </section>
      ))}
    </div>
  );
}

export function FaqList({ faq, title }: { faq: Faq[]; title?: string }) {
  return (
    <section className="lp-w lp-home-block lp-faq">
      {title && <h2 className="lp-title">{title}</h2>}
      <div>
        {faq.map(([q, a]) => (
          <div key={q}>{title ? <h3 className="lp-h3">{q}</h3> : <h2 className="lp-h3">{q}</h2>}<p>{a}</p></div>
        ))}
      </div>
    </section>
  );
}
