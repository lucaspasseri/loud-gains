import Journal from "./Journal";
import s from "./journal.module.css";
const name = "Loud Gains";
const tagline = "Less typing. More lifting.";
export const metadata = { title: name, description: tagline };
export default function Page() {
  return (
    <main className={s.page}>
      <div className={s.wrap}>
        <header>
          <div className={s.brand}>
            <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
              <rect width="40" height="40" rx="12" fill="#7345f7" />
              <path
                stroke="white"
                strokeWidth="3.4"
                strokeLinecap="round"
                d="M7 18v4m5-9v14m5-19v24m6-19v14m5-17v20m5-13v6"
              />
            </svg>
            {name}
          </div>
          <span>{tagline}</span>
        </header>
        <Journal />
      </div>
    </main>
  );
}
