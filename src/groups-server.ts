// Server-backed groups (Supabase RPC). Used once config.ts is filled and
// the user is signed in; until then groups.tsx keeps using the local
// api.getGroups() path. Shapes mirror the local group objects so the UI
// can switch over with minimal changes (ids become uuid strings).

import { rpc, session } from "./supabase";

export type ServerGroup = {
  id: string;
  name: string;
  inviteCode: string | null; // only the owner sees it
  isOwner: boolean;
  folderColor: string;
  createdAt: string;
  members: { username: string; isOwner: boolean; joinedAt: string }[];
  posts: {
    id: string;
    imageUrl: string;
    caption: string;
    authorName: string;
    mine: boolean;
    createdAt: string;
  }[];
};

const token = () => session.token;

export async function listMyGroups(): Promise<ServerGroup[]> {
  return rpc<ServerGroup[]>("list_my_groups", { p_token: token() });
}

export async function createServerGroup(name: string): Promise<{ id: string; inviteCode: string }> {
  return rpc("create_group", { p_token: token(), p_name: name });
}

export async function joinServerGroup(inviteCode: string): Promise<{ groupId: string; groupName: string }> {
  return rpc("join_group", { p_token: token(), p_invite_code: inviteCode });
}

export async function regenerateInviteCode(groupId: string): Promise<{ inviteCode: string }> {
  return rpc("regenerate_invite_code", { p_token: token(), p_group_id: groupId });
}

export async function updateServerGroupFolderColor(groupId: string, folderColor: string): Promise<void> {
  await rpc("update_group_folder_color", {
    p_token: token(), p_group_id: groupId, p_color: folderColor,
  });
}

export async function leaveServerGroup(groupId: string): Promise<{ deleted: boolean }> {
  return rpc("leave_group", { p_token: token(), p_group_id: groupId });
}

export async function removeServerGroupMember(groupId: string, username: string): Promise<void> {
  await rpc("remove_group_member", {
    p_token: token(), p_group_id: groupId, p_username: username,
  });
}

// Share one finished page image (compressed data URL, max ~2MB server-side).
export async function sharePost(groupId: string, imageDataUrl: string, caption = ""): Promise<{ id: string }> {
  return rpc("share_post", {
    p_token: token(), p_group_id: groupId, p_image_url: imageDataUrl, p_caption: caption,
  });
}

export async function deleteServerPost(postId: string): Promise<void> {
  await rpc("delete_post", { p_token: token(), p_post_id: postId });
}
