import Image from "next/image";
import Journal from "./Journal";
import s from "./journal.module.css";
const name = "Loud Gains";
const tagline = "Less typing. More lifting.";
export const metadata = {
  title: "Loud Gains — Voice Workout Tracker",
  description:
    "Speak or type each set, review the weight and reps, and compare your lifts with your last workout.",
};
export default function Page() {
  return (
    <main className={s.page}>
      <div className={s.wrap}>
        <header>
          <div className={s.brand}>
            <Image src="/icon.svg" width={40} height={40} alt="" unoptimized />
            {name}
          </div>
          <span>{tagline}</span>
        </header>
        <Journal />
      </div>
    </main>
  );
}
