import{a as w,t as v}from"./calendar-time-DJotm6hx.js";import{iR as u,iS as f}from"./hub-runtime-D11jpx9i.js";import"./main-CcDTKAB5.js";import"./send-q5FAu6Jk.js";import"./_commonjsHelpers-Cpj98o6Y.js";import"./custom-artwork-render-DTX5OAOW.js";const h=`query ($start: Int, $end: Int, $page: Int) {
  Page(page: $page, perPage: 50) {
    airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
      airingAt
      episode
      media {
        id
        idMal
        type
        isAdult
        format
        title { romaji english }
        coverImage { extraLarge large }
        bannerImage
        averageScore
        description
      }
    }
    pageInfo {
      hasNextPage
    }
  }
}`,A=30;function S(r){return String(r).padStart(2,"0")}function $(r){return r.replace(/<br\s*\/?>/gi," ").replace(/<[^>]+>/g,"").replace(/\s+/g," ").trim()}async function x(r,d){const g=Math.floor(new Date(r,d,1).getTime()/1e3),p=Math.floor(new Date(r,d+1,1).getTime()/1e3),n=[],m=new Set;let o=!1;for(let a=1;a<=A;a++){let i;try{i=await u(h,{start:g,end:p,page:a},void 0,o)}catch(t){if(!o&&t instanceof f&&t.isAuthenticationError)o=!0,i=await u(h,{start:g,end:p,page:a},void 0,!0);else throw t instanceof f&&t.status===429?new Error("AniList is rate-limiting calendar requests. Please try again shortly.",{cause:t}):t}const s=i.Page?.airingSchedules;if(!s)throw new Error("AniList returned an incomplete airing schedule.");for(const t of s){const e=t.media;if(!e||e.type!=="ANIME"||e.isAdult||e.format==="MOVIE"||t.episode==null)continue;const I=e.title?.english?.trim()||e.title?.romaji?.trim()||"Untitled",l=`${e.idMal!=null?`mal:${e.idMal}`:`anilist:${e.id}`}:1:${t.episode}`;if(m.has(l))continue;m.add(l);const c=t.airingAt*1e3;n.push({id:l,imdbId:null,type:"tv",name:`${I.replace(/\bSeason\s+(\d+)/i,"S$1")} E${S(t.episode)}`,poster:e.coverImage?.large??e.coverImage?.extraLarge??null,background:e.bannerImage??null,releaseDate:v(new Date(c)),releaseTime:w(new Date(c)),releaseAtMs:c,isAnime:!0,overview:e.description?$(e.description):"",voteAverage:e.averageScore!=null?e.averageScore/10:0})}if(!(i.Page?.pageInfo?.hasNextPage??s.length>=50))break;if(a===A)throw new Error("AniList returned more airing episodes than the calendar can load.")}return n.sort((a,i)=>a.releaseDate.localeCompare(i.releaseDate)),n}export{x as fetchAniListAiringCalendar};
