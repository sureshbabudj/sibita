export const Logo = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 1024 1024"
    className={className}
    aria-hidden
  >
    <rect width="1000" height="1000" x="12" y="12" fill="#135b82" rx="215" />
    <path
      fill="#fff"
      fillRule="evenodd"
      d="M226 318h572a64 64 0 0 1 64 64v72a58 58 0 0 0 0 116v72a64 64 0 0 1-64 64H226a64 64 0 0 1-64-64v-72a58 58 0 0 0 0-116v-72a64 64 0 0 1 64-64m156 77a63 63 0 0 0-63 63v108a63 63 0 0 0 63 63h76a63 63 0 0 0 63-63V458a63 63 0 0 0-63-63zm6 58h64a11 11 0 0 1 11 11v96a11 11 0 0 1-11 11h-64a11 11 0 0 1-11-11v-96a11 11 0 0 1 11-11m226-58h60v234h-60z"
    />
  </svg>
);
