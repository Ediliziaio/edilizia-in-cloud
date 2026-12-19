import HeroRete from "@/components/landing/HeroRete";
import { useState, useMemo, useEffect } from "react";
import { prioritaCaricamento } from "@/lib/immagini/prioritaCaricamento";
import { Link, useSearchParams } from "react-router-dom";
import { Clock, Search, ArrowRight } from "lucide-react";
import LandingNavbar from "@/components/landing/LandingNavbar";
import LandingFooter from "@/components/landing/LandingFooter";
import { blogIndice as blogPosts, categorieBlog as categories, type BlogPostScheda as BlogPost } from "@/data/blogIndice";
import { useSEO } from "@/hooks/useSEO";
import { JsonLd } from "@/components/seo/JsonLd";
import { HubSeoSchema } from "@/components/seo/HubSeoSchema";
import { BlogCover } from "@/components/blog/BlogCover";

const categoryColors: Record<string, string> = {
  "Gestione Cantieri": "bg-blue-100 text-blue-700",
  "Finanza": "bg-emerald-100 text-emerald-700",
  "HR & Personale": "bg-purple-100 text-purple-700",
  "Marketing": "bg-orange-100 text-orange-700",
  "Commerciale": "bg-rose-100 text-rose-700",
  "Digitalizzazione": "bg-slate-100 text-slate-700",
  "Normativa": "bg-amber-100 text-amber-800",
};

// Map categoria → slug per le pagine dedicate (SEO category pages)
const categoryToSlug: Record<string, string> = {
  "Gestione Cantieri": "gestione-cantieri",
  "Finanza": "finanza-edilizia",
  "HR & Personale": "hr-personale",
  "Marketing": "marketing-edilizia",
  "Commerciale": "commerciale-edilizia",
  "Digitalizzazione": "digitalizzazione-edilizia",
  "Normativa": "normativa-edilizia",
};

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

interface PostCardProps {
  post: BlogPost;
  featured?: boolean;
}

function PostCard({ post, featured = false }: PostCardProps) {
  const colorClass = categoryColors[post.category] ?? "bg-gray-100 text-gray-700";

  if (featured) {
    return (
      <Link
        to={`/blog/${post.slug}/`}
        className="group col-span-full grid md:grid-cols-2 bg-white rounded-2xl overflow-hidden shadow-md hover:shadow-xl transition-all duration-300 border border-gray-100"
      >
        <div className="relative overflow-hidden">
          <BlogCover
            src={post.coverImage}
            alt={post.title}
            loading="eager"
            {...prioritaCaricamento("high")}
            sizes="(max-width: 768px) 100vw, 600px"
            className="w-full aspect-video md:aspect-auto md:h-full object-cover md:object-left group-hover:scale-105 transition-transform duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
        </div>
        <div className="p-6 md:p-10 flex flex-col justify-center">
          <div className="flex items-center gap-3 mb-4">
            <span
              className={`inline-block px-3 py-1 rounded-full text-xs font-semibold ${colorClass}`}
            >
              {post.category}
            </span>
            <span className="text-xs text-gray-400 uppercase tracking-wider font-medium">
              In evidenza
            </span>
          </div>
          <h2 className="text-2xl md:text-3xl font-bold text-[#111111] mb-4 group-hover:text-eic-orange transition-colors leading-tight">
            {post.title}
          </h2>
          <p className="text-gray-500 leading-relaxed mb-6 line-clamp-3">
            {post.excerpt}
          </p>
          <div className="flex items-center justify-between">
            {/* Su telefono autore, data e minuti andavano a capo in tre colonne
                sfasate: lì restano data e minuti, su una riga. */}
            <div className="flex items-center gap-2 whitespace-nowrap text-sm text-gray-400 sm:gap-3">
              <span className="hidden sm:inline">{post.author.name}</span>
              <span className="hidden sm:inline">·</span>
              <span>{formatDate(post.publishedAt)}</span>
              <span>·</span>
              <span className="flex items-center gap-1">
                <Clock size={13} />
                {post.readTime} min
              </span>
            </div>
            <span className="flex items-center gap-1 text-eic-orange font-semibold text-sm group-hover:gap-2 transition-all">
              Leggi <ArrowRight size={15} />
            </span>
          </div>
        </div>
      </Link>
    );
  }

  return (
    <Link
      to={`/blog/${post.slug}/`}
      className="group bg-white rounded-2xl overflow-hidden shadow-sm hover:shadow-lg transition-all duration-300 border border-gray-100 flex flex-col"
    >
      <div className="relative overflow-hidden">
        <BlogCover
          src={post.coverImage}
          alt={post.title}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 380px"
          className="w-full aspect-video object-cover group-hover:scale-105 transition-transform duration-500"
        />
        {/* In alto a destra: a sinistra ogni copertina ha il logo stampato, e
            l'etichetta ci finiva sopra. */}
        <div className="absolute top-3 right-3">
          <span
            className={`inline-block px-3 py-1 rounded-full text-xs font-semibold shadow-sm ${colorClass}`}
          >
            {post.category}
          </span>
        </div>
      </div>
      <div className="p-6 flex flex-col flex-1">
        <h3 className="text-lg font-bold text-[#111111] mb-3 group-hover:text-eic-orange transition-colors leading-snug line-clamp-2">
          {post.title}
        </h3>
        <p className="text-gray-500 text-sm leading-relaxed mb-4 line-clamp-2 flex-1">
          {post.excerpt}
        </p>
        <div className="flex items-center justify-between pt-4 border-t border-gray-100">
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <span>{formatDate(post.publishedAt)}</span>
            <span>·</span>
            <span className="flex items-center gap-1">
              <Clock size={12} />
              {post.readTime} min
            </span>
          </div>
          <span className="flex items-center gap-1 text-eic-orange font-semibold text-xs group-hover:gap-2 transition-all">
            Leggi <ArrowRight size={13} />
          </span>
        </div>
      </div>
    </Link>
  );
}

// I percorsi affiancano le categorie per argomento, senza cambiare gli URL degli articoli.
const percorsiBlog = [
  {
    id: "guide-generali",
    titolo: "Guide generali",
    descrizione: "Marketing, preventivi, organizzazione e margini per chi dirige un’impresa edile.",
    tag: "guida generale",
    iniziali: [
      "aumentare-vendite-impresa-edile",
      "gestione-richieste-preventivi-edilizia-2027",
      "budget-cantieri-2027-commesse-squadre-cassa",
    ],
  },
  {
    id: "guide-gestionale",
    titolo: "Guide al gestionale",
    descrizione: "Procedure e prove pratiche per usare un software edile, importare dati e controllare il lavoro.",
    tag: "guida al gestionale",
    iniziali: [
      "importare-listino-fornitori-gestionale-edile-unita-misura",
      "reso-materiale-fornitore-commessa-gestionale-edile",
      "rapportino-offline-gestionale-edile-test-sincronizzazione",
    ],
  },
];

function PercorsiBlog() {
  const articolo = (post: BlogPost) => (
    <li key={post.slug}>
      <Link
        to={`/blog/${post.slug}/`}
        className="group flex items-start justify-between gap-3 rounded-sm py-2 text-sm font-medium leading-snug text-gray-800 hover:text-orange-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-eic-orange"
      >
        <span className="group-hover:underline">{post.title}</span>
        <ArrowRight size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-orange-700" />
      </Link>
    </li>
  );

  return (
    <section aria-label="Percorsi del blog" className="mb-10 grid gap-4 md:grid-cols-2">
      {percorsiBlog.map(({ id, titolo, descrizione, tag, iniziali }) => {
        const nuovi = blogPosts
          .filter((post) => post.tags.some((t) => t.toLowerCase() === tag))
          .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
        const pubblicati = new Map(
          [...nuovi, ...iniziali.flatMap((slug) => blogPosts.filter((post) => post.slug === slug))]
            .map((post) => [post.slug, post] as const)
        );
        const [primi, altri] = [
          [...pubblicati.values()].slice(0, 3),
          [...pubblicati.values()].slice(3),
        ];
        return (
          <section id={id} key={id} aria-labelledby={`${id}-titolo`} className="min-w-0 scroll-mt-44 rounded-2xl border border-gray-200 bg-white p-5 md:p-6">
            <h2 id={`${id}-titolo`} className="text-xl font-bold text-gray-950">{titolo}</h2>
            <p className="mt-1 text-sm leading-relaxed text-gray-600">{descrizione}</p>
            <ul className="mt-3 divide-y divide-gray-100">{primi.map(articolo)}</ul>
            {altri.length > 0 && (
              <details className="mt-2 border-t border-gray-100 pt-2">
                <summary className="cursor-pointer rounded-sm text-sm font-medium text-orange-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-eic-orange">
                  Altri articoli: {titolo.toLowerCase()}
                </summary>
                <ul className="mt-2 divide-y divide-gray-100">{altri.map(articolo)}</ul>
              </details>
            )}
          </section>
        );
      })}
    </section>
  );
}

/** Su telefono, articoli mostrati prima del «Mostra altri» (oltre all'articolo in evidenza). */
const ARTICOLI_SU_TELEFONO = 12;

export default function Blog() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeCategory, setActiveCategory] = useState<string>("Tutti");
  const [searchQuery, setSearchQuery] = useState<string>(
    () => searchParams.get("q") ?? ""
  );

  // Pagine di ricerca (?q=...) non devono essere indicizzate (thin/duplicate content)
  useSEO({
    title: "Blog Edilizia — Guide, Strategie e AI per Imprese Edili",
    description: "Articoli pratici per imprenditori edili: come aumentare i margini, gestire cantieri con l'AI, digitalizzare l'impresa edile e far crescere il business…",
    canonical: "/blog",
    keywords: "blog edilizia, guide impresa edile, strategia impresa costruzioni, digitalizzazione edilizia, AI edilizia articoli, gestione cantieri guide, margini edilizia, marketing impresa edile blog",
    noindex: searchQuery.trim().length > 0,
  });

  // Keep URL ?q= param in sync with the search box (shareable/bookmarkable URLs)
  useEffect(() => {
    const params: Record<string, string> = {};
    if (searchQuery.trim()) params.q = searchQuery.trim();
    // Una visita diretta a #guide-generali non deve perdere l’ancora al primo render.
    const normalized = new URLSearchParams(params).toString();
    if (searchParams.toString() !== normalized) {
      setSearchParams(params, { replace: true });
    }
  }, [searchQuery, searchParams, setSearchParams]);

  const filteredPosts = useMemo(() => {
    let posts = [...blogPosts].sort(
      (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    );

    if (activeCategory !== "Tutti") {
      posts = posts.filter((p) => p.category === activeCategory);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      posts = posts.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.excerpt.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    return posts;
  }, [activeCategory, searchQuery]);

  const [featured, ...rest] = filteredPosts;
  const [tuttiSuTelefono, setTuttiSuTelefono] = useState(false);

  return (
    <div className="min-h-screen bg-gray-50">
      <HubSeoSchema
        pageName="Blog"
        pagePath="/blog"
        pageDescription="Articoli, guide e analisi su software gestionale per imprese edili: cantieri, fatturazione SDI, HR, digitalizzazione."
        breadcrumbs={[
          { name: "Home", url: "/" },
          { name: "Blog", url: "/blog" },
        ]}
      />
      <JsonLd id="jsonld-breadcrumb-blog" data={{
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://www.ediliziaincloud.com/" },
          { "@type": "ListItem", "position": 2, "name": "Blog Edilizia", "item": "https://www.ediliziaincloud.com/blog" }
        ]
      }} />
      <JsonLd id="jsonld-blog-collection" data={{
        "@context": "https://schema.org",
        "@type": "Blog",
        "@id": "https://www.ediliziaincloud.com/blog",
        "name": "Blog Edilizia in Cloud",
        "description": "Guide e strategie per imprenditori edili: gestione cantieri, AI, margini, digitalizzazione",
        "url": "https://www.ediliziaincloud.com/blog",
        "inLanguage": "it",
        "publisher": {
          "@type": "Organization",
          "@id": "https://www.ediliziaincloud.com/#organization",
          "name": "Edilizia in Cloud"
        }
      }} />
      <JsonLd id="jsonld-blog-itemlist" data={{
        "@context": "https://schema.org",
        "@type": "ItemList",
        "name": "Articoli recenti — Blog Edilizia in Cloud",
        "url": "https://www.ediliziaincloud.com/blog",
        "numberOfItems": blogPosts.length,
        "itemListElement": blogPosts.slice(0, 12).map((post, i) => ({
          "@type": "ListItem",
          "position": i + 1,
          "url": `https://www.ediliziaincloud.com/blog/${post.slug}`,
          "name": post.title,
          "item": {
            "@type": "Article",
            "name": post.title,
            "description": post.excerpt,
            "url": `https://www.ediliziaincloud.com/blog/${post.slug}`,
            "image": post.coverImage,
            "datePublished": post.publishedAt,
          }
        }))
      }} />
      <LandingNavbar />

      {/* Hero */}
      <section className="relative isolate overflow-hidden bg-[#111111] pt-24 sm:pt-36 pb-12 sm:pb-20">
        <HeroRete className="-z-10" />
        <div className="max-w-6xl mx-auto px-6 text-center">
          <p className="text-eic-orange font-semibold text-sm uppercase tracking-widest mb-4">
            Edilizia in Cloud Blog
          </p>
          <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold text-white mb-6 leading-tight">
            Insights per{" "}
            <span className="text-eic-orange">Imprenditori Edili</span>
          </h1>
          <p className="text-white/60 text-lg md:text-xl max-w-2xl mx-auto mb-10 leading-relaxed">
            Guide pratiche, strategie testate e analisi di settore per far crescere
            la tua impresa edile nell'era digitale.
          </p>

          {/* Search */}
          <div className="relative max-w-md mx-auto">
            <Search
              size={18}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              type="text"
              placeholder="Cerca articoli, temi, tag…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-5 py-4 rounded-full bg-white/10 backdrop-blur-sm border border-white/20 text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-eic-orange/60 focus:bg-white/15 transition-all"
            />
          </div>
        </div>
      </section>

      {/* Category Filters */}
      <section className="sticky top-[68px] lg:top-[72px] z-30 bg-white/90 backdrop-blur-md border-b border-gray-200 shadow-sm">
        <div className="max-w-6xl mx-auto px-6 py-4">
          <div role="region" aria-label="Categorie del blog" tabIndex={0} className="flex items-center gap-2 overflow-x-auto scrollbar-hide py-1 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-eic-orange">
            {["Tutti", ...categories].map((cat) => {
              const catSlug = categoryToSlug[cat];
              // "Tutti" stays on /blog; categories navigate to their dedicated SEO page
              if (cat === "Tutti") {
                return (
                  <button
                    key="Tutti"
                    onClick={() => { setActiveCategory("Tutti"); setSearchQuery(""); }}
                    className={`whitespace-nowrap px-4 py-2 rounded-full text-sm font-medium transition-all duration-200 flex-shrink-0 ${
                      activeCategory === "Tutti" && !searchQuery
                        ? "bg-eic-orange text-white shadow-md shadow-eic-orange/30"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    Tutti
                  </button>
                );
              }
              return (
                <Link
                  key={cat}
                  to={catSlug ? `/blog/categoria/${catSlug}` : "/blog"}
                  className="whitespace-nowrap px-4 py-2 rounded-full text-sm font-medium bg-gray-100 text-gray-600 hover:bg-eic-orange hover:text-white transition-all duration-200 flex-shrink-0"
                >
                  {cat}
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Posts Grid */}
      <main className="max-w-6xl mx-auto px-6 py-14">
        {!searchQuery.trim() && <PercorsiBlog />}
        {filteredPosts.length === 0 ? (
          <div className="text-center py-24">
            <p className="text-gray-400 text-lg">
              Nessun articolo trovato per "{searchQuery}".
            </p>
            <button
              onClick={() => {
                setSearchQuery("");
                setActiveCategory("Tutti");
              }}
              className="mt-4 text-eic-orange font-medium hover:underline"
            >
              Mostra tutti gli articoli
            </button>
          </div>
        ) : (
          <>
          {/* Su telefono l'elenco completo erano oltre cento schede con la foto,
              43.000 px da scorrere: si vedono i primi 12 e gli altri a richiesta.
              Restano nell'HTML (solo nascosti), così i link agli articoli ci
              sono sempre per chi indicizza. Da tablet in su si vede tutto. */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8">
            {/* Featured post full-width */}
            {featured && <PostCard post={featured} featured />}
            {/* Rest of posts */}
            {rest.map((post, i) => (
              <div key={post.id} className={!tuttiSuTelefono && i >= ARTICOLI_SU_TELEFONO ? "max-md:hidden contents" : "contents"}>
                <PostCard post={post} />
              </div>
            ))}
          </div>
          {!tuttiSuTelefono && rest.length > ARTICOLI_SU_TELEFONO && (
            <div className="mt-8 text-center md:hidden">
              <button
                type="button"
                onClick={() => setTuttiSuTelefono(true)}
                className="rounded-full border border-eic-orange px-6 py-3 text-sm font-semibold text-eic-orange-deep hover:bg-orange-50"
              >
                Mostra altri {rest.length - ARTICOLI_SU_TELEFONO} articoli
              </button>
            </div>
          )}
          </>
        )}
      </main>

      {/* Newsletter CTA banner */}
      <section className="bg-[#111111] py-16">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <h2 className="text-2xl md:text-3xl font-bold text-white mb-3">
            Vuoi ricevere i nuovi articoli?
          </h2>
          <p className="text-white/60 mb-8">
            Iscriviti alla newsletter di Edilizia in Cloud e ricevi ogni settimana
            guide pratiche per far crescere la tua impresa.
          </p>
          <Link
            to="/demo/"
            className="inline-flex items-center gap-2 px-8 py-4 rounded-full bg-eic-orange text-white font-bold hover:bg-eic-orange-dark hover:scale-105 transition-all duration-200 shadow-lg shadow-eic-orange/30"
          >
            Richiedi una Demo Gratuita <ArrowRight size={18} />
          </Link>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
