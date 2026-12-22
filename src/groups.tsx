import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  ImagePlus,
  KeyRound,
  Plus,
  Save,
  Ticket,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { prepareImage } from "./lib";
import { FolderColorPicker, FolderVisual, Modal, PASTELS, TabBackgroundPicker } from "./ui";
import { displayName, errorMessage, useLanguage, type Language, type Translate } from "./i18n";

const FIELDS: any = new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) });

type GroupsData = ApiResponse<typeof api, "getGroups">;
type Group = GroupsData["groups"][number];

function errMsg(e: unknown, lang: Language, t: Translate): string {
  return errorMessage(e, lang, t);
}

async function copyText(text: string, showNotice: (m: string) => void, t: Translate) {
  try {
    await navigator.clipboard.writeText(text);
    showNotice(t("copied", { text }));
  } catch {
    showNotice(t("copyManually", { text }));
  }
}


// Mirror the nickname to localStorage and notify App, which gates the
// Ideas tab on the approved-nickname list.
function mirrorNickname(value: string) {
  try {
    localStorage.setItem("scrapbook-nickname", value);
  } catch {
    // Best-effort.
  }
  window.dispatchEvent(new Event("scrapbook-nickname-changed"));
}

/** Guest (non-owner) identity kept on their own device. */
function useLocalIdentity() {
  const [nickname, setNickname] = useState(
    () => localStorage.getItem("scrapbook-nickname") ?? "",
  );
  const [personalCode] = useState(() => {
    const saved = localStorage.getItem("scrapbook-personal-code");
    if (saved) return saved;
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let body = "";
    for (let i = 0; i < 6; i++) {
      body += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    const code = `MY-${body}`;
    localStorage.setItem("scrapbook-personal-code", code);
    return code;
  });
  useEffect(() => {
    localStorage.setItem("scrapbook-nickname", nickname);
  }, [nickname]);
  return { nickname, setNickname, personalCode };
}

export function GroupTab({
  showNotice,
  backgroundColor,
  onBackgroundColor,
}: {
  showNotice: (msg: string) => void;
  backgroundColor: string;
  onBackgroundColor: (color: string) => void;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const groupsQuery = useQuery({
    queryKey: ["groups"],
    queryFn: () =>
      api.getGroups({
        personalCode: window.localStorage.getItem("scrapbook-personal-code") ?? undefined,
      }),
  });
  const data = groupsQuery.data;
  const local = useLocalIdentity();
  const [ownerNickname, setOwnerNickname] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState("");
  const [groupNameError, setGroupNameError] = useState("");
  const [openGroupId, setOpenGroupId] = useState<number | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["groups"] });

  const nickname = data?.isOwner
    ? (ownerNickname ?? data.profile.nickname)
    : local.nickname;
  const personalCode = data?.isOwner ? data.profile.personalCode : local.personalCode;

  const saveProfile = useMutation({
    mutationFn: () => api.saveProfile({ nickname: nickname.trim() }),
    onSuccess: async (res) => {
      mirrorNickname(nickname.trim());
      await invalidate();
      showNotice(t("myCodeNotice", { code: res.personalCode }));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const createGroup = useMutation({
    mutationFn: () => api.createGroup({ name: newGroupName.trim() }),
    onSuccess: async (res) => {
      await invalidate();
      setNewGroupName("");
      showNotice(t("groupCreatedNotice", { code: res.inviteCode }));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const joinGroup = useMutation({
    mutationFn: () =>
      api.joinGroup({
        inviteCode: joinCode.trim(),
        nickname: nickname.trim(),
        personalCode,
      }),
    onSuccess: async (res) => {
      await invalidate();
      setJoinCode("");
      setJoinError("");
      showNotice(t("joinedGroupNotice", { group: res.groupName }));
    },
    onError: (e) => setJoinError(errMsg(e, lang, t)),
  });

  if (groupsQuery.isPending) {
    return (
      <div className="mx-auto max-w-md rounded-3xl bg-white p-10 text-center shadow-sm">
        <p className="text-sm font-semibold">{t("loadingGroups")}</p>
      </div>
    );
  }
  if (groupsQuery.error || !data) {
    return (
      <p role="alert" className="text-center text-sm text-[#e11d48]">
        {t("groupsLoadFailed")} {errorMessage(groupsQuery.error, lang, t, "groupsLoadFailed")}
      </p>
    );
  }

  const submitJoin = () => {
    if (!joinCode.trim()) {
      setJoinError(t("inviteCodeError"));
      return;
    }
    if (!nickname.trim()) {
      setJoinError(t("nicknameFirstError"));
      return;
    }
    setJoinError("");
    joinGroup.mutate();
  };

  return (
    <section>
      <div className="mb-4 flex items-center justify-end">
        <TabBackgroundPicker value={backgroundColor} onChange={onBackgroundColor} />
      </div>

      {data.pendingInvites.length > 0 && (
        <div className="mb-4 space-y-2">
          {data.pendingInvites.map((invite, i) => (
            <p
              key={`${invite.groupName}-${i}`}
              className="rounded-2xl bg-white px-4 py-3 text-sm font-semibold shadow-sm ring-1 ring-[var(--border)]"
            >
              {t("invitedToGroup", { group: invite.groupName })}
            </p>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <div className="relative w-full max-w-[360px] rounded-3xl border-2 border-[var(--border)] bg-white p-4 shadow-sm sm:p-5">
          <div className="tape -top-3 left-8 -rotate-3" />
          <p className="flex items-center gap-1.5 text-lg font-bold tracking-[-0.03em]">
            <KeyRound size={19} className="text-[var(--accent)]" /> {t("myCode")}
            <span
              className={`ml-1 rounded-full px-2.5 py-0.5 font-hand text-sm font-normal ${
                data.isOwner ? "bg-[var(--lavender)]" : "bg-[var(--mint)]"
              }`}
            >
              {data.isOwner ? t("admin") : t("member")}
            </span>
          </p>
          {!data.isOwner && (
            <p className="mt-1 text-sm text-[var(--dim)]">
              {t("memberNote")}
            </p>
          )}
          <label className="mt-3 block">
            <span className="text-sm font-semibold">{t("nickname")}</span>
            <input
              aria-label={t("myNickname")}
              {...FIELDS.saveProfile.nickname}
              value={nickname}
              onChange={(e) => {
                mirrorNickname(e.target.value);
                if (data.isOwner) setOwnerNickname(e.target.value);
                else local.setNickname(e.target.value);
              }}
              placeholder={t("nicknamePlaceholder")}
              className="mt-1 w-full rounded-xl border-2 border-[var(--border)] bg-white px-3 py-2 font-hand text-xl outline-none focus:border-[var(--accent)]"
            />
          </label>
          <div className="mt-3 flex items-center gap-2">
            {personalCode ? (
              <code className="min-w-0 flex-1 rounded-2xl bg-[#14171d] px-3 py-2.5 text-center font-mono text-lg tracking-widest text-white">
                {personalCode}
              </code>
            ) : (
              <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">
                {t("codeIssuedHint")}
              </p>
            )}
            {personalCode && (
              <button
                type="button"
                aria-label={t("copyMyCode")}
                title={t("copyMyCode")}
                onClick={() => void copyText(personalCode, showNotice, t)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--sky)] text-[#14171d]"
              >
                <Copy size={17} />
              </button>
            )}
            {data.isOwner && (
              <button
                type="button"
                aria-label={personalCode ? t("saveNickname") : t("getMyCode")}
                title={personalCode ? t("saveNickname") : t("getMyCode")}
                onClick={() => saveProfile.mutate()}
                disabled={saveProfile.isPending}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#14171d] text-white shadow disabled:opacity-50"
              >
                <Save size={17} />
              </button>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {data.isOwner && (
            <div className="relative rounded-3xl bg-white p-4 shadow-sm sm:p-5">
              <p className="flex items-center gap-1.5 text-lg font-bold tracking-[-0.03em]">
                <Plus size={19} className="text-[var(--accent)]" /> {t("newGroup")}
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  aria-label={t("newGroupName")}
                  {...FIELDS.createGroup.name}
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder={t("newGroupPlaceholder")}
                  className="min-w-0 flex-1 rounded-xl border-2 border-[var(--border)] px-3 py-2 font-hand text-xl outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newGroupName.trim()) {
                      setGroupNameError(t("groupNameError"));
                      return;
                    }
                    setGroupNameError("");
                    createGroup.mutate();
                  }}
                  disabled={createGroup.isPending}
                  className="shrink-0 rounded-full bg-[#14171d] px-5 py-2 font-hand text-lg text-white disabled:opacity-50"
                >
                  {t("create")}
                </button>
              </div>
              {groupNameError && (
                <p role="alert" className="mt-1.5 text-sm font-bold text-[#e11d48]">
                  {groupNameError}
                </p>
              )}
              <p className="mt-1.5 text-sm text-[var(--dim)]">
                {t("groupsNote")}
              </p>
            </div>
          )}

          <div className="relative rounded-3xl bg-white p-4 shadow-sm sm:p-5">
            <p className="flex items-center gap-1.5 text-lg font-bold tracking-[-0.03em]">
              <Ticket size={19} className="text-[var(--accent)]" /> {t("joinWithInvite")}
            </p>
            <div className="mt-2 flex gap-2">
              <input
                aria-label={t("groupInviteCode")}
                {...FIELDS.joinGroup.inviteCode}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="GRP-XXXXXX"
                className="min-w-0 flex-1 rounded-xl border-2 border-[var(--border)] px-3 py-2 font-mono text-lg tracking-widest outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={submitJoin}
                disabled={joinGroup.isPending}
                className="shrink-0 rounded-full bg-[var(--accent)] px-5 py-2 font-hand text-lg text-white shadow disabled:opacity-50"
              >
                {joinGroup.isPending ? t("joining") : t("join")}
              </button>
            </div>
            {joinError && (
              <p role="alert" className="mt-1.5 text-sm font-bold text-[#e11d48]">
                {joinError}
              </p>
            )}
          </div>
        </div>
      </div>

      {data.groups.length > 0 && (
        <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 xl:grid-cols-3">
          {data.groups.map((group) => (
            <GroupFolder
              key={group.id}
              group={group}
              onOpen={() => setOpenGroupId(group.id)}
            />
          ))}
        </div>
      )}
      {openGroupId !== null &&
        (() => {
          const openGroup = data.groups.find((group) => group.id === openGroupId);
          if (!openGroup) return null;
          return (
            <Modal title={openGroup.name} onClose={() => setOpenGroupId(null)}>
              <GroupCard
                group={openGroup}
                index={0}
                isOwner={data.isOwner}
                myNickname={nickname}
                showNotice={showNotice}
              />
            </Modal>
          );
        })()}
    </section>
  );
}

/**
 * One group as a manila folder, like the idea folders: no writing on
 * the folder, the latest shared image clipped on as a polaroid, and
 * only the group name and creation date below in the typewriter face.
 * Clicking opens the group, where the folder color can be changed.
 */
function GroupFolder({ group, onOpen }: { group: Group; onOpen: () => void }) {
  const { t } = useLanguage();
  const cover = group.posts[0]?.imageUrl;
  const dateText = group.createdAt.slice(0, 10).replaceAll("-", ".");
  return (
    <div>
      <button
        type="button"
        aria-label={t("openGroup", { group: group.name })}
        onClick={onOpen}
        className="relative block aspect-[5/4] w-full text-left drop-shadow-[0_14px_22px_rgba(15,23,42,0.22)] transition hover:-translate-y-0.5"
      >
        <FolderVisual color={group.folderColor} coverUrl={cover} />
      </button>
      <div className="mt-2.5 flex items-baseline justify-between gap-3 px-1">
        <p className="min-w-0 font-typewriter text-[15px] leading-snug text-[var(--text)]">
          {group.name}
        </p>
        <p className="shrink-0 font-typewriter text-[11px] tracking-wider text-[var(--dim)]">
          {dateText}
        </p>
      </div>
    </div>
  );
}

function GroupCard({
  group,
  index,
  isOwner,
  myNickname,
  showNotice,
}: {
  group: Group;
  index: number;
  isOwner: boolean;
  myNickname: string;
  showNotice: (msg: string) => void;
}) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState("");
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [inviteNickname, setInviteNickname] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [confirmDeletePost, setConfirmDeletePost] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["groups"] });
  const invite = useMutation({
    mutationFn: () =>
      api.inviteByCode({
        groupId: group.id,
        personalCode: inviteCodeInput.trim(),
        nickname: inviteNickname.trim(),
      }),
    onSuccess: async () => {
      await invalidate();
      setInviteCodeInput("");
      setInviteNickname("");
      showNotice(t("inviteSeatMade"));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const removeMember = useMutation({
    mutationFn: (memberId: number) => api.removeMember({ memberId }),
    onSuccess: async () => {
      await invalidate();
      showNotice(t("memberRemoved"));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const setFolderColor = useMutation({
    mutationFn: (folderColor: string) =>
      api.updateGroupFolderColor({ groupId: group.id, folderColor }),
    onSuccess: async () => {
      await invalidate();
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const deleteGroup = useMutation({
    mutationFn: () => api.deleteGroup({ groupId: group.id }),
    onSuccess: async () => {
      await invalidate();
      showNotice(t("groupDeleted"));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });
  const deletePost = useMutation({
    mutationFn: (id: number) => api.deleteGroupPost({ id }),
    onSuccess: async () => {
      await invalidate();
      setConfirmDeletePost(null);
      showNotice(t("sharedImageDeleted"));
    },
    onError: (e) => showNotice(errMsg(e, lang, t)),
  });

  const uploadFinished = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const prepared = await prepareImage(file, 1200, "jpeg");
      await api.addGroupPost({
        groupId: group.id,
        image: { dataBase64: prepared.dataBase64, mimeType: prepared.mimeType },
        caption: caption.trim(),
        authorName: myNickname.trim(),
      });
      await invalidate();
      setCaption("");
      showNotice(t("finishedSharedToGroup"));
    } catch (e) {
      showNotice(errMsg(e, lang, t));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <article className="relative rounded-3xl bg-white p-4 shadow-[0_8px_20px_rgba(15,23,42,0.12)] sm:p-5">
      <div
        className={`tape ${index % 2 ? "tape-sky" : ""} -top-3 left-10 ${index % 2 ? "rotate-2" : "-rotate-2"}`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-2xl font-bold tracking-[-0.04em]">
          <Users size={22} className="text-[var(--accent)]" /> {group.name}
        </h3>
        <button
          type="button"
          aria-label={t("copyInviteCode", { group: group.name })}
          onClick={() => void copyText(group.inviteCode, showNotice, t)}
          className="flex items-center gap-1.5 rounded-full bg-[var(--butter)] px-3 py-1 font-mono text-sm tracking-wider"
        >
          <Ticket size={14} /> {group.inviteCode} <Copy size={13} />
        </button>
        {isOwner &&
          (confirmDeleteGroup ? (
            <button
              type="button"
              onClick={() => deleteGroup.mutate()}
              className="ml-auto rounded-full bg-[#e11d48] px-3.5 py-1.5 font-hand text-base text-white"
            >
              {t("deleteGroupConfirm")}
            </button>
          ) : (
            <button
              type="button"
              aria-label={t("deleteGroup", { group: group.name })}
              onClick={() => setConfirmDeleteGroup(true)}
              className="ml-auto flex items-center rounded-full bg-[var(--pink)] px-3 py-1.5"
            >
              <Trash2 size={15} />
            </button>
          ))}
      </div>

      <div className="mt-3">
        <FolderColorPicker
          value={group.folderColor}
          pending={setFolderColor.isPending}
          onChange={(next) => setFolderColor.mutate(next)}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" aria-label={t("groupMembers")}>
        {group.members.map((member, i) => (
          <span
            key={member.id}
            className="flex items-center gap-1 rounded-full px-2.5 py-0.5 font-hand text-base"
            style={{ backgroundColor: PASTELS[i % PASTELS.length] }}
          >
            {displayName(member.nickname, t) || t("unnamed")}
            {member.personalCode && (
              <span className="font-mono text-[11px] tracking-wide text-[#475061]">
                {member.personalCode}
              </span>
            )}
            {member.pending && <span className="text-xs text-[var(--dim)]">{t("inviting")}</span>}
            {isOwner && (
              <button
                type="button"
                aria-label={t("removeMember", { name: displayName(member.nickname, t) })}
                onClick={() => removeMember.mutate(member.id)}
                className="ml-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white/70 text-xs"
              >
                ×
              </button>
            )}
          </span>
        ))}
      </div>

      {isOwner && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-white px-3 py-2.5 ring-1 ring-[var(--border)]">
          <UserPlus size={17} className="text-[var(--dim)]" />
          <input
            aria-label={t("inviteFriendCode")}
            {...FIELDS.inviteByCode.personalCode}
            value={inviteCodeInput}
            onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
            placeholder={t("inviteFriendCodePlaceholder")}
            className="min-w-44 flex-1 rounded-full border-2 border-[var(--border)] bg-white px-3 py-1.5 font-mono text-sm tracking-wider outline-none focus:border-[var(--accent)]"
          />
          <input
            aria-label={t("inviteFriendNickname")}
            {...FIELDS.inviteByCode.nickname}
            value={inviteNickname}
            onChange={(e) => setInviteNickname(e.target.value)}
            placeholder={t("nicknameOptionalPlaceholder")}
            className="w-32 rounded-full border-2 border-[var(--border)] bg-white px-3 py-1.5 text-sm outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            onClick={() => {
              if (!inviteCodeInput.trim()) {
                setInviteError(t("friendCodeError"));
                return;
              }
              setInviteError("");
              invite.mutate();
            }}
            disabled={invite.isPending}
            className="rounded-full bg-[var(--lavender)] px-4 py-1.5 font-hand text-base disabled:opacity-50"
          >
            {t("inviteByCode")}
          </button>
          {inviteError && (
            <p role="alert" className="w-full text-sm font-bold text-[#e11d48]">
              {inviteError}
            </p>
          )}
        </div>
      )}

      {group.posts.length === 0 ? (
        <p className="mt-4 rounded-2xl border-2 border-dashed border-[var(--border)] px-4 py-6 text-center font-hand text-lg text-[var(--dim)]">
          {t("noGroupPosts")}
        </p>
      ) : (
        <div className="mt-4 columns-2 gap-3 md:columns-3">
          {group.posts.map((post) => (
            <figure
              key={post.id}
              className="relative mb-3 break-inside-avoid overflow-hidden rounded-2xl shadow-sm"
            >
              <img
                src={post.imageUrl}
                alt={post.caption || t("sharedImageAlt")}
                className="w-full object-cover"
                loading="lazy"
              />
              <figcaption className="bg-[#f8fafc] px-3 py-2">
                {post.caption && <p className="font-hand text-lg leading-tight">{post.caption}</p>}
                <p className="text-xs text-[var(--dim)]">
                  {displayName(post.authorName, t) || t("member")} ·{" "}
                  {new Date(post.createdAt).toLocaleDateString("en-US")}
                </p>
              </figcaption>
              {post.mine &&
                (confirmDeletePost === post.id ? (
                  <button
                    type="button"
                    onClick={() => deletePost.mutate(post.id)}
                    className="absolute right-2 top-2 rounded-full bg-[#e11d48] px-3 py-1 font-hand text-sm text-white shadow"
                  >
                    {t("deleteShort")}
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={t("deleteSharedImage")}
                    onClick={() => setConfirmDeletePost(post.id)}
                    className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow"
                  >
                    <Trash2 size={15} />
                  </button>
                ))}
            </figure>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          aria-label={t("sharedCaption")}
          {...FIELDS.addGroupPost.caption}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder={t("sharedCaptionPlaceholder")}
          className="min-w-44 flex-1 rounded-full border-2 border-[var(--border)] px-3.5 py-2 text-sm outline-none focus:border-[var(--accent)]"
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-1.5 rounded-full bg-[var(--mint)] px-4 py-2 font-hand text-lg disabled:opacity-50"
        >
          <ImagePlus size={17} /> {uploading ? t("uploading") : t("uploadFinishedImage")}
        </button>
        <input
          ref={fileRef}
          aria-label={t("chooseFinishedImage")}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void uploadFinished(e.target.files)}
        />
      </div>
    </article>
  );
}
