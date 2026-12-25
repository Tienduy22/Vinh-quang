/** Original WordPress dates were recorded in Vietnam local time. Date-only values use local midnight. */
export function originalPublicationDate(data: {legacy_published_at?: string | null; publishedAt?: Date | null}): Date | undefined {
 const raw=data.legacy_published_at?.trim();
 if(raw){
  const local=/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?$/.exec(raw);
  const date=new Date(local?`${local[1]}T${local[2]||"00:00:00"}+07:00`:raw);
  if(!Number.isNaN(date.getTime()))return date;
 }
 return data.publishedAt??undefined;
}
