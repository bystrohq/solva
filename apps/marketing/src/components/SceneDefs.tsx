import { useEffect, useState } from 'react'

export function SceneDefs() {
  const [photoLoaded, setPhotoLoaded] = useState(false)

  useEffect(() => {
    const probe = new Image()
    probe.onload = () => setPhotoLoaded(true)
    probe.src = '/room.webp'
  }, [])

  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <linearGradient id="gWall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F6EEDC" />
          <stop offset="1" stopColor="#EBDDBC" />
        </linearGradient>
        <linearGradient id="gFloor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#DDC8A0" />
          <stop offset="1" stopColor="#CBB085" />
        </linearGradient>
        <linearGradient id="gLight" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFF8DC" stopOpacity=".95" />
          <stop offset="1" stopColor="#FFF8DC" stopOpacity="0" />
        </linearGradient>
        <g id="sceneContent">
          <g id="art" display={photoLoaded ? 'none' : undefined}>
            <rect width="900" height="600" fill="url(#gWall)" />
            <polygon points="560,0 770,0 660,430 470,430" fill="url(#gLight)" opacity=".6" />
            <rect y="420" width="900" height="180" fill="url(#gFloor)" />
            <rect y="414" width="900" height="8" fill="#CDB68C" opacity=".55" />
            <path d="M0 478H900M0 540H900" stroke="#BFA47A" strokeWidth="1.5" opacity=".35" />
            <ellipse cx="300" cy="508" rx="292" ry="46" fill="#C9AC7B" opacity=".4" />
            <ellipse cx="300" cy="508" rx="262" ry="34" fill="none" stroke="#F6EEDC" strokeWidth="2" opacity=".5" />
            {/* frame */}
            <rect x="140" y="70" width="130" height="98" rx="5" fill="#fff" stroke="#E2BB4B" strokeWidth="5" />
            <rect x="152" y="82" width="106" height="74" fill="#F2E6CB" />
            <polygon points="152,156 190,112 214,138 232,120 258,156" fill="#4F7A57" />
            <circle cx="228" cy="102" r="9" fill="#E4806A" />
            {/* shadows */}
            <ellipse cx="200" cy="446" rx="190" ry="9" fill="#3b2c12" opacity=".14" />
            <ellipse cx="436" cy="442" rx="40" ry="7" fill="#3b2c12" opacity=".16" />
            <ellipse cx="595" cy="434" rx="110" ry="8" fill="#3b2c12" opacity=".14" />
            <ellipse cx="790" cy="442" rx="70" ry="7" fill="#3b2c12" opacity=".14" />
            {/* sofa */}
            <rect x="48" y="288" width="304" height="104" rx="28" fill="#4E6F4A" />
            <rect x="40" y="350" width="320" height="66" rx="18" fill="#5C8156" />
            <rect x="26" y="328" width="52" height="98" rx="24" fill="#456443" />
            <rect x="322" y="328" width="52" height="98" rx="24" fill="#456443" />
            <rect x="76" y="338" width="122" height="60" rx="14" fill="#6A9163" />
            <rect x="202" y="338" width="122" height="60" rx="14" fill="#6A9163" />
            <rect x="92" y="304" width="52" height="50" rx="12" fill="#F1CF63" transform="rotate(-10 118 329)" />
            <path d="M104 322l30-6M102 332l30-6" stroke="#E0B63F" strokeWidth="3" strokeLinecap="round" />
            <rect x="46" y="422" width="9" height="20" rx="3" fill="#3A2C1C" />
            <rect x="345" y="422" width="9" height="20" rx="3" fill="#3A2C1C" />
            {/* lamp */}
            <rect x="433" y="128" width="5" height="312" fill="#2B2A27" />
            <ellipse cx="435.5" cy="440" rx="30" ry="6" fill="#2B2A27" />
            <path d="M404 132L468 132L452 80L420 80Z" fill="#E9BE3C" />
            <ellipse cx="436" cy="132" rx="32" ry="6" fill="#FFF0B0" />
            {/* bike */}
            <g fill="none" stroke="#25231F" strokeWidth="5" strokeLinecap="round">
              <circle cx="535" cy="392" r="40" />
              <circle cx="655" cy="392" r="40" />
            </g>
            <path
              d="M495 392H575M535 352V432M507 364L563 420M563 364L507 420M615 392H695M655 352V432M627 364L683 420M683 364L627 420"
              stroke="#25231F"
              strokeWidth="1.2"
              opacity=".35"
            />
            <path
              d="M535 392L572 342H638L655 392M572 342L592 392H535M638 342L592 392"
              fill="none"
              stroke="#2F5B7A"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M560 331H586M638 342L634 326H652M572 342L574 332"
              fill="none"
              stroke="#25231F"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <circle cx="592" cy="392" r="6" fill="#25231F" />
            {/* table + coffee machine */}
            <rect x="730" y="390" width="120" height="10" rx="4" fill="#8C6A43" />
            <rect x="742" y="400" width="7" height="40" fill="#6F5233" />
            <rect x="831" y="400" width="7" height="40" fill="#6F5233" />
            <rect x="764" y="330" width="62" height="60" rx="10" fill="#2D2B28" />
            <rect x="770" y="322" width="50" height="14" rx="6" fill="#3C3A36" />
            <circle cx="781" cy="350" r="4" fill="#FFD233" />
            <rect x="778" y="364" width="34" height="8" rx="3" fill="#6B6862" />
            <rect x="790" y="376" width="14" height="12" rx="2" fill="#fff" />
          </g>
          <image
            id="photo"
            x="0"
            y="0"
            width="900"
            height="600"
            preserveAspectRatio="xMidYMid slice"
            href="/room.webp"
            opacity={photoLoaded ? 1 : 0}
          />
        </g>
      </defs>
    </svg>
  )
}
