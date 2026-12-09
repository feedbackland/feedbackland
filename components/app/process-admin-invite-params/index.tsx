"use client";
import { useQueryState } from "nuqs";
import { useEffect, useRef, useCallback, useState } from "react";
import { SignUpInDialog } from "@/components/app/sign-up-in/dialog";
import { useAuth } from "@/hooks/use-auth";
import { useRedeemAdminInvite } from "@/hooks/use-redeem-admin-invite";
import { useAdminInvite } from "@/hooks/use-admin-invite";

export function ProcessAdminInviteParams() {
  const { isLoaded } = useAuth();
  const [token, setToken] = useQueryState("admin-invite-token");
  const [, setEmail] = useQueryState("admin-invite-email");
  const close = useCallback(() => {
    void setToken(null);
    void setEmail(null);
  }, [setToken, setEmail]);
  if (!isLoaded || !token) return null;
  return <InviteFlow key={token} token={token} onClose={close} />;
}
function InviteFlow({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
}) {
  const { session, isLoaded, signOut, refreshSession } = useAuth();
  const { query } = useAdminInvite({ adminInviteToken: token });
  const { mutate } = useRedeemAdminInvite();
  const attempted = useRef(false);
  const [error, setError] = useState("");
  const recipient = query.isFetching ? undefined : query.data?.email;
  const matches =
    !!session &&
    !!recipient &&
    session.user.email.toLowerCase() === recipient.toLowerCase();
  useEffect(() => {
    if (!isLoaded || !matches || !query.isSuccess || attempted.current) return;
    attempted.current = true;
    mutate(
      { adminInviteToken: token },
      {
        onSuccess() {
          void refreshSession();
          onClose();
        },
        onError() {
          setError(
            "This invitation could not be accepted. It may have expired or been withdrawn.",
          );
        },
      },
    );
  }, [
    isLoaded,
    matches,
    query.isSuccess,
    mutate,
    token,
    refreshSession,
    onClose,
  ]);
  if (query.isError || error)
    return (
      <p role="alert">
        {error || "This invitation cannot be opened."}{" "}
        <button onClick={onClose}>Dismiss</button>
      </p>
    );
  if (!isLoaded || !recipient) return null;
  if (session && !matches)
    return (
      <div role="dialog" aria-label="Switch account for invitation">
        <p>
          This invitation is for {recipient}. Sign in with that account to
          accept it.
        </p>
        <button
          onClick={() =>
            void signOut().catch(() =>
              setError(
                "Could not switch accounts. Try opening the invitation again.",
              ),
            )
          }
        >
          Switch account
        </button>{" "}
        <button onClick={onClose}>Dismiss</button>
      </div>
    );
  return (
    <SignUpInDialog
      open={!session}
      initialSelectedMethod="sign-up"
      onClose={onClose}
      closeOnSuccess={false}
    />
  );
}
