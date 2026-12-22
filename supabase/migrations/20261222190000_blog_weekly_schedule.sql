-- Thursday 09:00 UTC: preview to Jack. Sunday 09:00 UTC: send, if he has approved it.
select cron.schedule('blog-weekly-preview', '0 9 * * 4', $$select private.call_blog_weekly('preview')$$);
select cron.schedule('blog-weekly-send', '0 9 * * 0', $$select private.call_blog_weekly('send')$$);
