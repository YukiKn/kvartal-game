// Run from the friend's browser so this checks their path to the host.
const element = id => document.getElementById(id)
element('address').textContent = location.origin
element('game').href = '/' + location.search
element('again').onclick = () => location.reload()
const report = (id,ok) => {
  element(id).textContent = ok ? 'Є зв’язок' : 'Немає відповіді'
  element(id).className = ok ? 'ok' : 'failed'
  return ok
}
async function checkServer() {
  const request = new AbortController()
  const timer = setTimeout(()=>request.abort(),8000)
  try {
    const response = await fetch('/api/info',{cache:'no-store',signal:request.signal})
    return response.ok && (await response.json()).game === 'kvartal'
  } catch { return false }
  finally {clearTimeout(timer)}
}
function checkLive() {
  return new Promise(resolve=>{
    let socket, finished = false
    const script = document.createElement('script')
    const timer = setTimeout(()=>finish(false),12000)
    function finish(ok) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      socket?.disconnect()
      resolve(ok)
    }
    script.src = '/socket.io/socket.io.js'
    script.onerror = ()=>finish(false)
    script.onload = ()=>{
      if (finished || !window.io) return finish(false)
      socket = window.io({reconnection:false,timeout:8000})
      socket.once('connect_error',()=>finish(false))
      socket.once('connect',()=>{
        const code = new URLSearchParams(location.search).get('room')
        if (!code || !/^[A-Z0-9]{5}$/.test(code)) return finish(true)
        socket.timeout(3000).emit('usedColors',code,(error,result)=>finish(!error && result?.ok===true))
      })
    }
    document.head.append(script)
  })
}
Promise.all([checkServer().then(ok=>report('server',ok)),checkLive().then(ok=>report('live',ok))]).then(([server,live])=>{
  element('result').textContent = !server
    ? 'Сторінка завантажилась, але сервер гри не відповів. Попросіть хоста перевірити вікно сервера та надіслати свіже посилання.'
    : !live ? 'Сайт доступний, але гра не відповідає. Спробуйте інший браузер і повідомте хосту, який рядок не пройшов перевірку.'
    : 'З цього пристрою сервер і гра доступні. Відкрийте гру та увійдіть до кімнати.'
})
