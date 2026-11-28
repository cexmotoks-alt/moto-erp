export default function Yetkisiz() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-4">
      <h1 className="sayfa-baslik">Yetkiniz yok · Nuk keni qasje</h1>
      <p className="alt-metin">Hesabınıza henüz bir rol atanmamış veya bu sayfayı görme yetkiniz yok. Yöneticiyle görüşün.</p>
      <form action="/cikis" method="post"><button className="btn btn-ikincil">Çıkış · Dil</button></form>
    </main>
  );
}
