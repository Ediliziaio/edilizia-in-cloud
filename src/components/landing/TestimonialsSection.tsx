import { ArrowLeft, ArrowRight, Quote } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { landingReviews, type LandingReview } from "@/data/landingReviews";
import "./TestimonialsSection.css";

function ReviewCard({ review }: { review: LandingReview }) {
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const quoteRef = useRef<HTMLQuoteElement>(null);
  const quoteId = useId();
  const long = review.quote.length > 180;

  useEffect(() => {
    const element = quoteRef.current;
    if (!element || !long || expanded) return;
    const measure = () => {
      if (element.clientHeight > 0) setTruncated(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : undefined;
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [long, expanded]);
  return (
    <figure className={`eic-review-card${review.id % 6 === 2 ? " eic-review-card-dark" : ""}`}>
      <div className="eic-review-card-heading">
        <span className="eic-review-topic">{review.topic}</span>
        <Quote size={22} strokeWidth={1.5} aria-hidden="true" />
      </div>
      <blockquote ref={quoteRef} id={quoteId} className={`eic-review-copy${review.quote.length < 140 ? " eic-review-copy-short" : ""}${long && !expanded ? " eic-review-copy-preview" : ""}`}>
        {review.quote}
      </blockquote>
      {(truncated || expanded) && (
        <button type="button" className="eic-review-read-more" aria-expanded={expanded} aria-controls={quoteId} onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Riduci" : "Leggi tutta"}<ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
      <figcaption className="eic-review-card-footer">
        <div className="eic-review-author">
          <span className="eic-review-avatar" aria-hidden="true">{review.displayName.split(" ").map((part) => part[0]).join("")}</span>
          <span>{review.displayName}</span>
        </div>
        <span className="eic-review-number" aria-label={`Recensione ${review.id}`}>{String(review.id).padStart(2, "0")}</span>
      </figcaption>
    </figure>
  );
}

export default function TestimonialsSection() {
  const [range, setRange] = useState({ first: 0, last: 0 });
  const scroller = useRef<HTMLDivElement>(null);
  const reviewsId = useId();
  const noteId = useId();

  const syncRange = useCallback(() => {
    const el = scroller.current;
    if (!el || el.children.length < 2) return;
    const first = el.children[0] as HTMLElement;
    const second = el.children[1] as HTMLElement;
    const step = second.offsetLeft - first.offsetLeft;
    if (step <= 0) return;
    const visible = Math.max(1, Math.round((el.clientWidth + 20) / step));
    const index = Math.min(landingReviews.length - visible, Math.max(0, Math.round(el.scrollLeft / step)));
    const last = Math.min(landingReviews.length - 1, index + visible - 1);
    setRange((current) => current.first === index && current.last === last ? current : { first: index, last });
  }, []);

  useEffect(() => {
    syncRange();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncRange) : undefined;
    if (scroller.current) observer?.observe(scroller.current);
    window.addEventListener("resize", syncRange);
    return () => { observer?.disconnect(); window.removeEventListener("resize", syncRange); };
  }, [syncRange]);

  const move = (direction: -1 | 1) => {
    const el = scroller.current;
    if (!el) return;
    const index = Math.max(0, Math.min(landingReviews.length - 1, range.first + direction));
    const target = el.children[index] as HTMLElement | undefined;
    const first = el.children[0] as HTMLElement | undefined;
    if (!target || !first) return;
    el.scrollTo({ left: target.offsetLeft - first.offsetLeft, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return (
    <section id="recensioni" className="eic-proof-section" aria-labelledby="eic-proof-heading">
      <div className="eic-proof-container">
        <div className="eic-proof-intro">
          <p className="eic-proof-eyebrow"><span />Esperienze con Edilizia in Cloud</p>
          <h2 id="eic-proof-heading">Chi lo usa,<br /><span>lo racconta.</span></h2>
          <p className="eic-proof-description">Cantieri, preventivi, conti. La gestione di ogni giorno, nelle parole di chi ci lavora.</p>
        </div>

        <div className="eic-proof-reviews-header">
          <div>
            <h3>Le recensioni, parola per parola.</h3>
            <p id={noteId}>I nomi sono pseudonimi. I loghi non identificano gli autori delle singole recensioni.</p>
          </div>
          <div className="eic-proof-controls">
            <span className="eic-proof-range" aria-live="polite" aria-atomic="true">{range.first + 1}{range.last > range.first ? `–${range.last + 1}` : ""}<span> / {landingReviews.length}</span></span>
            <button type="button" aria-label="Recensione precedente" aria-controls={reviewsId} disabled={range.first === 0} onClick={() => move(-1)}><ArrowLeft size={20} aria-hidden="true" /></button>
            <button type="button" aria-label="Recensione successiva" aria-controls={reviewsId} disabled={range.last === landingReviews.length - 1} onClick={() => move(1)}><ArrowRight size={20} aria-hidden="true" /></button>
          </div>
        </div>
        <div ref={scroller} id={reviewsId} className="eic-proof-reviews" onScroll={syncRange} role="region" aria-label="Le 30 recensioni di Edilizia in Cloud" aria-describedby={noteId} tabIndex={0}>
          {landingReviews.map((review) => <ReviewCard key={review.id} review={review} />)}
        </div>
        <p className="eic-proof-footnote">{landingReviews.length} recensioni da leggere. Scorri, oppure usa le frecce.</p>
      </div>
    </section>
  );
}
